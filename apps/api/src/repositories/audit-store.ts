import { and, desc, eq, lt } from 'drizzle-orm'
import type { Pool, PoolClient } from 'pg'
import type { AuditEvent, AuditQuery } from '../contracts/audit.js'
import { auditActor } from '../platform/audit-actor.js'
import { orm } from '../platform/db.js'
import { auditLog } from '../platform/schema.js'

// Call with the writer's transaction for mutations. Never serialize a request or response.
export async function recordAudit(client: Pool | PoolClient, ...events: AuditEvent[]) {
  const actor = auditActor.getStore()
  const store = orm(client)
  const chunkSize = 500
  for (let i = 0; i < events.length; i += chunkSize) {
    const rows = events.slice(i, i + chunkSize).map((event): typeof auditLog.$inferInsert => ({
      source: actor?.source ?? 'local',
      actorId: actor ? BigInt(actor.userId) : null,
      displayName: actor?.displayName,
      action: event.action,
      targetType: event.targetType,
      targetId: event.targetId,
      outcome: event.outcome ?? 'success',
      changes: event.changes ?? {},
    }))
    await store.insert(auditLog).values(rows)
  }
}

export function createAuditRepository(db: Pool) {
  const store = orm(db)

  async function list({ before, actorId, targetId, limit }: AuditQuery) {
    const filters = []
    if (before) filters.push(lt(auditLog.id, BigInt(before)))
    if (actorId) filters.push(eq(auditLog.actorId, BigInt(actorId)))
    if (targetId) filters.push(eq(auditLog.targetId, targetId))
    const rows = await store
      .select()
      .from(auditLog)
      .where(and(...filters))
      .orderBy(desc(auditLog.id))
      .limit(limit + 1)
    const items = rows.slice(0, limit).map((row) => ({
      ...row,
      id: String(row.id),
      actorId: row.actorId?.toString() ?? null,
      occurredAt: row.occurredAt.toISOString(),
    }))
    let nextBefore = null
    if (rows.length > limit) nextBefore = items[items.length - 1].id
    return { items, nextBefore }
  }

  return { list, record: (event: AuditEvent) => recordAudit(db, event) }
}
