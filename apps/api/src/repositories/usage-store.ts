import { and, desc, eq, gt, gte, isNull, lt, sql, type SQL } from 'drizzle-orm'
import type { Pool, PoolClient } from 'pg'
import { orm, transaction } from '../platform/db.js'
import { jobs, settings as config, usageEvents } from '../platform/schema.js'
import { recordAudit } from './audit-store.js'

// All paid operations in both processes take this lock before reserving funds.
export async function sharedAllowance(client: PoolClient) {
  const store = orm(client)
  const [settings] = await store.select({ budget: config.budget }).from(config).for('update')
  const [{ spent, pendingUntil }] = await store
    .select({
      spent:
        sql`coalesce(sum(coalesce(${usageEvents.cost},0) + ${usageEvents.reserved}),0)`.mapWith(
          Number,
        ),
      // A private search may settle in the bot process without waking the API worker.
      pendingUntil: sql<string | null>`(min(${usageEvents.created_at} + interval '3 minutes')
        filter (where ${usageEvents.outcome} = 'pending' and ${usageEvents.job_id} is null
          and ${usageEvents.created_at} > now() - interval '3 minutes'))::text`,
    })
    .from(usageEvents)
    .where(gte(usageEvents.created_at, sql`date_trunc('month', now(), 'UTC')`))
  return { remaining: settings.budget - spent, pendingUntil }
}

function reserve(
  db: Pool,
  operation: 'analysis' | 'query' | 'agent',
  model: string,
  reserved: number,
) {
  return transaction(db, async (client) => {
    if ((await sharedAllowance(client)).remaining < reserved) return
    const id = await insertUsageEvent(client, { operation, model, reserved })
    if (operation !== 'analysis') return id
    await recordAudit(client, {
      action: 'character.draft.reserve',
      targetType: 'usage',
      targetId: id,
      changes: { reserved },
    })
    return id
  })
}

const settingsFields = {
  budget: config.budget,
  toolLimit: config.tool_limit,
  dailySearchLimit: config.daily_search_limit,
}

async function settings(db: Pool) {
  const [row] = await orm(db).select(settingsFields).from(config)
  return row
}

type SettingsPatch = Partial<Awaited<ReturnType<typeof settings>>>

async function configure(db: Pool, patch: SettingsPatch) {
  if (Object.values(patch).every((value) => value === undefined)) return settings(db)
  return transaction(db, async (client) => {
    const store = orm(client)
    const [before] = await store.select(settingsFields).from(config).for('update')
    const [after] = await store
      .update(config)
      .set({
        budget: patch.budget,
        tool_limit: patch.toolLimit,
        daily_search_limit: patch.dailySearchLimit,
      })
      .returning(settingsFields)
    await recordAudit(client, {
      action: 'settings.update',
      targetType: 'settings',
      targetId: null,
      changes: {
        previousBudget: before.budget,
        budget: after.budget,
        previousToolLimit: before.toolLimit,
        toolLimit: after.toolLimit,
        previousDailySearchLimit: before.dailySearchLimit,
        dailySearchLimit: after.dailySearchLimit,
      },
    })
    return after
  })
}

async function recoverPendingCharges(db: Pool) {
  // Interactive calls have no job lease. Quarantine orphans after their request
  // deadline, including after a crash. A late result cannot overwrite reconciliation.
  await orm(db)
    .update(usageEvents)
    .set({ outcome: 'uncertain', held: true })
    .where(
      and(
        isNull(usageEvents.job_id),
        eq(usageEvents.outcome, 'pending'),
        gt(usageEvents.reserved, 0),
        lt(usageEvents.created_at, sql`now() - interval '3 minutes'`),
      ),
    )
}

async function usageReport(db: Pool) {
  const store = orm(db)
  const {
    created_at,
    operation,
    model,
    outcome,
    input_tokens,
    output_tokens,
    cost,
    reserved,
    latency_ms,
  } = usageEvents
  const report = (precision: 'day' | 'month') =>
    store
      .select({
        period:
          sql<string>`date_trunc(${precision}, ${created_at} AT TIME ZONE 'UTC')::date::text`.as(
            'period',
          ),
        operation,
        model,
        outcome,
        calls: sql<number>`count(*)::int`,
        input_tokens: sql<number | null>`sum(${input_tokens})::float8`,
        output_tokens: sql<number | null>`sum(${output_tokens})::float8`,
        cost: sql<number | null>`sum(${cost})::float8`,
        unknown_costs: sql<number>`count(*) FILTER (WHERE ${cost} IS NULL)::int`,
        reserved: sql<number>`sum(${reserved})::float8`,
        latency_ms: sql<number | null>`round(avg(${latency_ms}))::int`,
      })
      .from(usageEvents)
      .groupBy((row) => [row.period, operation, model, outcome])
      .orderBy((row) => [desc(row.period), operation, model, outcome])
  const held = await store
    .select({
      id: usageEvents.id,
      job_id: usageEvents.job_id,
      keyId: usageEvents.key_id,
      operation: usageEvents.operation,
      created_at: usageEvents.created_at,
      reserved: usageEvents.reserved,
    })
    .from(usageEvents)
    .where(eq(usageEvents.held, true))
  return { daily: await report('day'), monthly: await report('month'), held }
}

async function reconcileHeldCharge(db: Pool, attemptId: string, cost: number) {
  return transaction(db, async (client) => {
    const store = orm(client)
    const [released] = await store
      .update(usageEvents)
      .set({ held: false, reserved: 0, cost })
      .where(and(eq(usageEvents.id, attemptId), eq(usageEvents.held, true)))
      .returning({ jobId: usageEvents.job_id })
    if (!released) return false
    await store
      .update(jobs)
      .set({ state: 'failed', error: 'Charge reconciled. Retry manually.' })
      .where(and(eq(jobs.attempt_id, attemptId), eq(jobs.state, 'held')))
    await recordAudit(client, {
      action: 'usage.reconcile',
      targetType: 'usage',
      targetId: attemptId,
      changes: { jobId: released.jobId, cost },
    })
    return true
  })
}

export async function insertUsageEvent(
  db: Pool | PoolClient,
  event: typeof usageEvents.$inferInsert,
) {
  const [row] = await orm(db).insert(usageEvents).values(event).returning({ id: usageEvents.id })
  return row.id
}

export type UsageCharge = {
  outcome: 'success' | 'failed' | 'uncertain'
  input_tokens: number | null
  output_tokens: number | null
  cost: number | null
}

export async function settleUsageEvent(
  db: Pool | PoolClient,
  id: string,
  started: number,
  charge: UsageCharge,
) {
  const { cost } = charge
  let held: boolean | SQL = false
  let reserved: number | undefined = 0
  if (cost === null) {
    held = gt(usageEvents.reserved, 0)
    reserved = undefined
  }
  const result = await orm(db)
    .update(usageEvents)
    .set({ ...charge, latency_ms: Date.now() - started, held, reserved })
    .where(and(eq(usageEvents.id, id), eq(usageEvents.outcome, 'pending')))
  return result.rowCount === 1
}

function settleDraft(db: Pool, id: string, started: number, charge: UsageCharge) {
  return transaction(db, async (client) => {
    if (!(await settleUsageEvent(client, id, started, charge))) return
    await recordAudit(client, {
      action: 'character.draft',
      targetType: 'usage',
      targetId: id,
      ...(charge.outcome !== 'success' && { outcome: 'failed' as const }),
      changes: { cost: charge.cost, chargeOutcome: charge.outcome },
    })
  })
}

export function createUsageRepository(db: Pool, { recoverPendingOnRead = true } = {}) {
  return {
    reserveDraft: (model: string, reserved: number) => reserve(db, 'analysis', model, reserved),
    reserveSearch: (operation: 'query' | 'agent', model: string, reserved: number) =>
      reserve(db, operation, model, reserved),
    settleDraft: (id: string, started: number, charge: UsageCharge) =>
      settleDraft(db, id, started, charge),
    rejectDraft: (reason: 'provider' | 'not-found' | 'budget') =>
      recordAudit(db, {
        action: 'character.draft',
        targetType: 'usage',
        targetId: null,
        outcome: 'failed',
        changes: { reason },
      }),
    settings: () => settings(db),
    configure: (patch: SettingsPatch) => configure(db, patch),
    async usage() {
      if (recoverPendingOnRead) await recoverPendingCharges(db)
      return usageReport(db)
    },
    reconcileHeldCharge: (id: string, cost: number) => reconcileHeldCharge(db, id, cost),
    settle: (id: string, started: number, charge: UsageCharge) =>
      settleUsageEvent(db, id, started, charge),
  }
}

export type UsageRepository = ReturnType<typeof createUsageRepository>
