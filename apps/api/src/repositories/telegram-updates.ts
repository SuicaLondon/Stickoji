import { and, eq, gt, lt, notExists, sql } from 'drizzle-orm'
import type { Pool } from 'pg'
import { orm } from '../platform/db.js'
import { telegramBotState, telegramUpdates as updates } from '../platform/schema.js'
import { deleteExpiredSearchTurns } from './telegram-search-store.js'

export function createTelegramUpdates(db: Pool) {
  const store = orm(db)

  // Telegram holds the payload for retries. Keep only the position of a waiting
  // message so a sticker cannot overtake a known, pending /cancel.
  async function claim(id: number, sender: string, inline: boolean) {
    if (inline) {
      const inserted = await store
        .insert(updates)
        .values({ id, inlineSender: sender })
        .onConflictDoNothing()
        .returning({ id: updates.id })
      if (inserted.length) return 'claimed'
      return 'duplicate'
    }
    await store.insert(updates).values({ id, waitingSender: sender }).onConflictDoNothing()
    const cutoff = sql`now() - interval '5 minutes'`
    const earlier = store
      .select({ id: updates.id })
      .from(updates)
      .where(
        and(eq(updates.waitingSender, sender), lt(updates.id, id), gt(updates.receivedAt, cutoff)),
      )
    const active = store
      .select({ id: updates.id })
      .from(updates)
      .where(eq(updates.busySender, sender))
    const acquire = () =>
      store
        .update(updates)
        .set({ busySender: sender, waitingSender: null, receivedAt: sql`now()` })
        .where(
          and(
            eq(updates.id, id),
            eq(updates.waitingSender, sender),
            notExists(earlier),
            notExists(active),
          ),
        )
        .returning({ id: updates.id })
    if ((await acquire()).length) return 'claimed'
    const [seen] = await store
      .select({ waiting: updates.waitingSender })
      .from(updates)
      .where(eq(updates.id, id))
    if (!seen?.waiting) return 'duplicate'

    // A terminated function cannot release its claim. No invocation lasts over five minutes.
    const expired = await store
      .update(updates)
      .set({ busySender: null })
      .where(and(eq(updates.busySender, sender), lt(updates.receivedAt, cutoff)))
      .returning({ id: updates.id })
    if (expired.length && (await acquire()).length) return 'claimed'
    return 'busy'
  }

  async function release(id: number, retrySender?: string) {
    await store
      .update(updates)
      .set({ busySender: null, waitingSender: retrySender ?? null })
      .where(eq(updates.id, id))
  }

  async function isCurrent(id: number, sender: string) {
    const [newer] = await store
      .select({ id: updates.id })
      .from(updates)
      .where(and(eq(updates.inlineSender, sender), gt(updates.id, id)))
      .limit(1)
    return !newer
  }

  async function cleanup() {
    await store.delete(telegramBotState).where(lt(telegramBotState.expiresAt, sql`now()`))
    await store.delete(updates).where(lt(updates.receivedAt, sql`now() - interval '24 hours'`))
    await deleteExpiredSearchTurns(db)
  }

  return { claim, release, isCurrent, cleanup }
}
