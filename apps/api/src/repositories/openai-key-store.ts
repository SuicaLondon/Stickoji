import { and, count, eq, exists, isNotNull, isNull, notExists, sql } from 'drizzle-orm'
import type { PgColumn } from 'drizzle-orm/pg-core'
import type { Pool, PoolClient } from 'pg'
import type { KeyError, KeySummary } from '../contracts/openai-keys.js'
import { orm, transaction } from '../platform/db.js'
import { openAIKeys as keys, usageEvents as usage } from '../platform/schema.js'
import { recordAudit } from './audit-store.js'

type NewKey = Pick<KeySummary, 'id' | 'suffix' | 'priority' | 'enabled'> & { encrypted: string }
export type StoredKey = Pick<NewKey, 'id' | 'encrypted'>
type KeyPatch = Partial<Pick<KeySummary, 'priority' | 'enabled'>>

const targetType = 'openai-key'
const current = (id: string) => and(eq(keys.id, id), isNull(keys.deletedAt))
const total = (column: PgColumn) => sql`coalesce(sum(${column}), 0)`.mapWith(Number)

async function readKey(client: Pool | PoolClient, id?: string): Promise<StoredKey | undefined> {
  const [row] = await orm(client)
    .select({ id: keys.id, encrypted: keys.encrypted })
    .from(keys)
    .where(id === undefined ? isNull(keys.deletedAt) : current(id))
    .limit(1)
  if (row?.encrypted != null) return { id: row.id, encrypted: row.encrypted }
}

export function createOpenAIKeyRepository(db: Pool) {
  const store = orm(db)

  async function list(): Promise<KeySummary[]> {
    const rows = await store
      .select({
        id: keys.id,
        suffix: keys.suffix,
        priority: keys.priority,
        enabled: keys.enabled,
        deleted: isNotNull(keys.deletedAt).mapWith(Boolean),
        lastError: keys.lastError,
        lastErrorAt: keys.lastErrorAt,
        calls: count(usage.id),
        cost: total(usage.cost),
        reserved: total(usage.reserved),
        inputTokens: total(usage.input_tokens),
        outputTokens: total(usage.output_tokens),
      })
      .from(keys)
      .leftJoin(usage, eq(usage.key_id, sql`${keys.id}::text`))
      .groupBy(keys.id)
      .orderBy(keys.priority, keys.id)
    return rows.map((row) => ({ ...row, lastErrorAt: row.lastErrorAt?.toISOString() ?? null }))
  }

  async function candidates() {
    const rows = await store
      .select({
        id: keys.id,
        encrypted: sql<string | null>`case when ${keys.enabled} then ${keys.encrypted} end`,
      })
      .from(keys)
      .orderBy(keys.priority, keys.id)
    // An empty managed pool must never reactivate an old environment credential.
    if (!rows.length) return null
    const active = []
    for (const { id, encrypted } of rows) {
      if (encrypted) active.push({ id, encrypted })
    }
    return active
  }

  function find(id: string) {
    return readKey(db, id)
  }

  function add(input: NewKey, canOpen: (key: StoredKey) => boolean) {
    return transaction(db, async (client) => {
      // Serialize first writes across deployments, including when the table is empty.
      await client.query('LOCK TABLE openai_keys IN SHARE ROW EXCLUSIVE MODE')
      const existing = await readKey(client)
      if (existing && !canOpen(existing)) return false
      await orm(client).insert(keys).values(input)
      await recordAudit(client, {
        action: 'openai-key.add',
        targetType,
        targetId: input.id,
        changes: { priority: input.priority, enabled: input.enabled },
      })
      return true
    })
  }

  function update(id: string, { priority, enabled }: KeyPatch) {
    return transaction(db, async (client) => {
      const [changes] = await orm(client)
        .update(keys)
        .set({ priority, enabled })
        .where(current(id))
        .returning({ priority: keys.priority, enabled: keys.enabled })
      if (!changes) return false
      await recordAudit(client, {
        action: 'openai-key.update',
        targetType,
        targetId: id.toLowerCase(),
        changes,
      })
      return true
    })
  }

  function remove(id: string) {
    return transaction(db, async (client) => {
      const removed = await orm(client)
        .update(keys)
        .set({ enabled: false, encrypted: null, deletedAt: sql`now()` })
        .where(current(id))
      if (!removed.rowCount) return false
      await recordAudit(client, {
        action: 'openai-key.delete',
        targetType,
        targetId: id.toLowerCase(),
      })
      return true
    })
  }

  async function attribute(
    attemptId: string,
    keyId: string,
  ): Promise<'assigned' | 'inactive' | 'unavailable'> {
    // Recheck eligibility at dispatch in case an owner changed the pool during failover.
    const managed = store.select({ id: keys.id }).from(keys)
    let allowed = notExists(managed)
    if (keyId !== 'environment') {
      allowed = exists(managed.where(and(current(keyId), eq(keys.enabled, true))))
    }
    const pending = and(eq(usage.id, attemptId), eq(usage.outcome, 'pending'))
    const result = await store.update(usage).set({ key_id: keyId }).where(and(pending, allowed))
    if (result.rowCount === 1) return 'assigned'
    if (keyId === 'environment') return 'unavailable'

    // Only skip a disabled or removed key while the reservation is still pending.
    const [inactive] = await store
      .select({ id: keys.id })
      .from(keys)
      .innerJoin(usage, pending)
      .where(and(eq(keys.id, keyId), eq(keys.enabled, false)))
    if (inactive) return 'inactive'
    return 'unavailable'
  }

  async function report(id: string, error: KeyError | null, test = false) {
    if (id === 'environment' || (!error && !test)) return
    await transaction(db, async (client) => {
      const result = await orm(client)
        .update(keys)
        .set({ lastError: error, lastErrorAt: error ? sql`now()` : null })
        .where(current(id))
      if (!test || !result.rowCount) return
      await recordAudit(client, {
        action: 'openai-key.test',
        targetType,
        targetId: id,
        outcome: error ? 'failed' : 'success',
      })
    })
  }

  return { list, candidates, find, add, update, remove, attribute, report }
}

export type OpenAIKeyRepository = ReturnType<typeof createOpenAIKeyRepository>
