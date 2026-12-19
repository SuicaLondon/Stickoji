import { createHmac } from 'node:crypto'
import { and, desc, eq, gt, inArray, ne, sql } from 'drizzle-orm'
import { EncryptJWT, jwtDecrypt } from 'jose'
import type { Pool } from 'pg'
import {
  continuationSeconds,
  maxSearchEntries,
  type ImportState,
  type SearchInput,
} from '../contracts/telegram-state.js'
import type { AdminState } from '../contracts/telegram-admin.js'
import { orm } from '../platform/db.js'
import { telegramBotState as entries } from '../platform/schema.js'

// Keep chat IDs, message IDs, deep links and search text out of persisted metadata.
export function createTelegramBotState(db: Pool, secret: string) {
  if (!secret) throw new Error('Telegram continuations require a server secret.')
  const store = orm(db)
  const derive = (label: string) => createHmac('sha256', secret).update('sticko:bot-state:' + label)
  const encryptionKey = derive('encryption').digest()
  const index = (label: string) => derive('index:' + label).digest('base64url')
  const searchOwner = (userId: number) => index('search:' + userId)
  const searchKey = (userId: number, key: string) => index('entry:' + userId + ':' + key)
  const live = (key: string) => and(eq(entries.key, key), gt(entries.expiresAt, sql`now()`))

  async function seal(key: string, data: SearchInput | ImportState | AdminState) {
    const value = await new EncryptJWT({ data })
      .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
      .setSubject(key)
      .setExpirationTime(Math.floor(Date.now() / 1000) + continuationSeconds)
      .encrypt(encryptionKey)
    return { value, expiresAt: sql`now() + make_interval(secs => ${continuationSeconds})` }
  }

  // The authenticated subject binds each value to a single sender, purpose and lookup key.
  async function read<T>(key: string, value: string): Promise<T | undefined> {
    try {
      const { payload } = await jwtDecrypt<{ data: T }>(value, encryptionKey, {
        keyManagementAlgorithms: ['dir'],
        contentEncryptionAlgorithms: ['A256GCM'],
        subject: key,
        requiredClaims: ['exp'],
      })
      return payload.data
    } catch {
      return undefined
    }
  }

  const memory = {
    async remember(userId: number, name: string, data: SearchInput) {
      const owner = searchOwner(userId)
      const key = searchKey(userId, name)
      const sealed = await seal(key, data)
      // Discard the oldest prompts in the same database round trip as the write.
      const oldest = store
        .select({ key: entries.key })
        .from(entries)
        .where(and(eq(entries.owner, owner), ne(entries.key, key)))
        .orderBy(desc(entries.expiresAt), entries.key)
        .offset(maxSearchEntries - 1)
      const evict = store
        .$with('evict')
        .as(
          store.delete(entries).where(inArray(entries.key, oldest)).returning({ key: entries.key }),
        )
      await store
        .with(evict)
        .insert(entries)
        .values({ owner, key, ...sealed })
        .onConflictDoUpdate({ target: entries.key, set: sealed })
    },
    async clear(userId: number) {
      await store.delete(entries).where(eq(entries.owner, searchOwner(userId)))
    },
    async reply(userId: number, messageId: number) {
      const key = searchKey(userId, 'reply:' + messageId)
      const [row] = await store.select().from(entries).where(live(key))
      if (row) return read<SearchInput>(key, row.value)
    },
    async take(userId: number, name: string) {
      const key = searchKey(userId, name)
      const [row] = await store.delete(entries).where(live(key)).returning()
      if (row) return read<SearchInput>(key, row.value)
    },
  }

  function prompts<T extends ImportState | AdminState>(
    label: string,
    sender: (state: T) => number,
  ) {
    const promptKey = (chatId: number) => index(label + ':' + chatId)
    return {
      async save(state: T) {
        const key = promptKey(sender(state))
        const sealed = await seal(key, state)
        await store
          .insert(entries)
          .values({ owner: key, key, ...sealed })
          .onConflictDoUpdate({ target: entries.key, set: sealed })
      },
      async find(chatId: number) {
        const key = promptKey(chatId)
        const [row] = await store.select().from(entries).where(live(key))
        if (!row) return
        const state = await read<T>(key, row.value)
        if (!state) return
        // Consume only the prompt we inspected, even if another request replaced it.
        async function claim() {
          const result = await store
            .delete(entries)
            .where(and(live(key), eq(entries.value, row.value)))
          return result.rowCount === 1
        }
        return { state, claim }
      },
    }
  }
  return {
    memory,
    imports: prompts<ImportState>('import', (state) => state.sender.chatId),
    administration: prompts<AdminState>('admin', (state) => state.chatId),
  }
}
