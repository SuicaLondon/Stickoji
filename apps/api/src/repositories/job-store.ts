import {
  and,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  lt,
  lte,
  notExists,
  or,
  sql,
  type SQL,
} from 'drizzle-orm'
import type { Pool, PoolClient } from 'pg'
import { operationalErrors } from '../contracts/job-errors.js'
import { publishCharacters } from './character-store.js'
import { syncPage, syncWindow } from './dashboard-sync.js'
import { recordAudit } from './audit-store.js'
import { hasTelegramFile } from './media-store.js'
import { contextInProgress } from './context-store.js'
import { lockAdminGrant } from './admin-grant.js'
import { orm, transaction } from '../platform/db.js'
import { jobs, stickers, stickerSets, usageEvents } from '../platform/schema.js'
import type { Analysis } from '../contracts/inference.js'
import {
  sharedAllowance,
  insertUsageEvent,
  settleUsageEvent,
  type UsageCharge,
} from './usage-store.js'

const now = sql`now()`
// An explicit worker wake (key change, restart or retry) can recheck these jobs.
const waitForKey = sql`'infinity'::timestamptz`

export const jobFields = {
  id: jobs.id,
  sticker_id: jobs.sticker_id,
  state: jobs.state,
  stage: jobs.stage,
  attempts: jobs.attempts,
  error: jobs.error,
  created_at: jobs.created_at,
  attempt_id: jobs.attempt_id,
}

// Every write stamps a job with its transaction. A delivery keeps the stamp of the write
// that queued the job, so a late failure can tell whether anything has changed since.
export const deliveryFields = { ...jobFields, sync_xid: jobs.sync_xid }
export type QueuedJob = Pick<typeof jobs.$inferSelect, 'id' | 'sync_xid'>

export async function enqueue(client: PoolClient, stickerId: string, reanalyze = false) {
  const store = orm(client)
  const [sticker] = await store
    .select({ baseRevisionId: stickers.active_revision })
    .from(stickers)
    .where(eq(stickers.id, stickerId))
    .for('update')
  if (!sticker || (sticker.baseRevisionId && !reanalyze)) return null
  const [job] = await store
    .insert(jobs)
    .values({ sticker_id: stickerId })
    .onConflictDoNothing()
    .returning(jobFields)
  if (!job) return null
  await recordAudit(client, {
    action: 'analysis.request',
    targetType: 'sticker',
    targetId: job.sticker_id,
    changes: { jobId: job.id, reanalyze, baseRevisionId: sticker.baseRevisionId },
  })
  return job
}

// Hosted workers can fetch the confirmed sticker from Telegram without local storage.
export function hostedSticker(store: ReturnType<typeof orm>) {
  const still = and(eq(stickers.format, 'webp'), eq(stickers.moving, false))
  const video = and(eq(stickers.format, 'webm'), eq(stickers.moving, true))
  return and(hasTelegramFile(store), or(still, video, eq(stickers.format, 'tgs')))
}

function hostedMedia(store: ReturnType<typeof orm>) {
  // Check the job's sticker by primary key. An IN query can scan the entire catalog
  // to decide whether a single stalled job is eligible for redelivery.
  return isNotNull(
    store
      .select({ id: stickers.id })
      .from(stickers)
      .where(and(eq(stickers.id, jobs.sticker_id), hostedSticker(store))),
  )
}

// An import can move a sticker's only Telegram file while its job is running. A lost attempt
// must still be found and held, which sends nothing. Every other step needs the file.
function hostedReady(store: ReturnType<typeof orm>) {
  return or(eq(jobs.state, 'running'), hostedMedia(store))
}

function hostedTarget(store: ReturnType<typeof orm>, jobId: string) {
  return and(eq(jobs.id, jobId), eq(jobs.hosted, true), hostedReady(store))
}

const expiredLease = and(eq(jobs.state, 'running'), lte(jobs.lease_until, now))
const held = { state: 'held' as const, error: 'Lease expired. Verify billing before retrying.' }

function stalled(store: ReturnType<typeof orm>) {
  // Serial processing can leave healthy batches queued for several minutes.
  // A lease records a recent claim even after that sticker finishes.
  const recentClaim = store
    .select({ id: jobs.id })
    .from(jobs)
    .where(and(eq(jobs.hosted, true), gt(jobs.lease_until, now)))
  const waiting = and(
    eq(jobs.state, 'queued'),
    lte(jobs.available_at, sql`${now} - interval '3 minutes'`),
    notExists(recentClaim),
  )
  return and(eq(jobs.hosted, true), or(waiting, expiredLease))
}

function listingFields(store: ReturnType<typeof orm>, expired?: SQL) {
  if (!expired) return jobFields
  const redeliverable = sql<boolean>`case when ${expired} then ${hostedReady(store)} else false end`
  return { ...jobFields, redeliverable }
}

async function syncJobs(db: Pool, hosted: boolean, cursor?: string) {
  const store = orm(db)
  const window = syncWindow(store, 'jobs', cursor)
  // A lease can expire without a write. Always include stalled jobs so the client can
  // clear an old retry flag on any job omitted from this response.
  let expired
  if (hosted) expired = stalled(store)
  const rows = await store
    .select({ cursor: window.cursor, since: window.since, item: listingFields(store, expired) })
    .from(window)
    .leftJoin(jobs, or(gte(jobs.sync_xid, window.since), expired))
    // The dashboard receives millisecond timestamps and breaks ties by ID.
    .orderBy(desc(sql`date_trunc('milliseconds', ${jobs.created_at})`), jobs.id)
  return syncPage(rows)
}

// A lost worker may have sent the paid request. Keep the reservation until reconciliation.
async function holdExpired(store: ReturnType<typeof orm>, target: SQL | undefined) {
  const expired = store
    .$with('expired')
    .as(
      store
        .update(jobs)
        .set(held)
        .where(and(target, expiredLease))
        .returning({ attemptId: jobs.attempt_id }),
    )
  await store
    .with(expired)
    .update(usageEvents)
    .set({ held: true, outcome: 'uncertain' })
    .from(expired)
    .where(and(eq(usageEvents.id, expired.attemptId), eq(usageEvents.outcome, 'pending')))
}

// The dashboard names the action its button showed. Another admin may have changed the job since,
// and a late check of a lost attempt must never become a paid retry.
const actionStates = {
  retry: inArray(jobs.state, ['failed', 'paused']),
  resume: eq(jobs.state, 'queued'),
  check: eq(jobs.state, 'running'),
}
export type JobAction = keyof typeof actionStates
const retryable = actionStates.retry
const resetRetry = { state: 'queued' as const, error: null, attempts: 0 }

function retryAudit(
  job: Pick<typeof jobs.$inferSelect, 'id' | 'sticker_id' | 'stage' | 'attempt_id' | 'error'>,
) {
  return {
    action: 'analysis.retry',
    targetType: 'sticker',
    targetId: job.sticker_id,
    changes: {
      jobId: job.id,
      stage: job.stage,
      previousAttemptId: job.attempt_id,
      // Keep the job's sanitized failure reason before retry clears it.
      ...(job.error && { reason: job.error }),
    },
  }
}

function retryBatch(db: Pool, ids: string[], hosted: boolean) {
  return transaction(db, async (client) => {
    const store = orm(client)
    await lockAdminGrant(store)
    // Lock overlapping selections in the same order. Only a single-job action can rescue a stalled delivery.
    const selected = await store
      .select(jobFields)
      .from(jobs)
      .where(
        and(
          sql`${jobs.id} = any(${sql.param(ids)}::uuid[])`,
          retryable,
          hosted ? hostedMedia(store) : undefined,
        ),
      )
      .orderBy(jobs.id)
      .for('update')
    if (!selected.length) return []
    const locked = selected.map((job) => job.id)
    const queued = await store
      .update(jobs)
      .set({ ...resetRetry, hosted, available_at: now })
      .where(sql`${jobs.id} = any(${sql.param(locked)}::uuid[])`)
      .returning({ id: jobs.id, sync_xid: jobs.sync_xid })
    await recordAudit(client, ...selected.map(retryAudit))
    return queued
  })
}

function retry(db: Pool, jobId: string, action: JobAction, hosted: boolean) {
  return transaction(db, async (client) => {
    const store = orm(client)
    await lockAdminGrant(store)
    let eligible: SQL | undefined = retryable
    if (hosted) eligible = and(hostedReady(store), or(retryable, stalled(store)))
    const target = eq(jobs.id, jobId)
    const [current] = await store
      .select(jobFields)
      .from(jobs)
      .where(and(target, actionStates[action], eligible))
      .for('update')
    if (!current) return null

    let job
    if (current.state === 'running') {
      await holdExpired(store, target)
      job = { ...current, ...held }
    } else {
      // An overdue delivery keeps the original draft and attempt count. Moving the
      // timestamp forward prevents concurrent rescues from sending another message.
      const redelivery = current.state === 'queued'
      const [updated] = await store
        .update(jobs)
        .set({
          hosted,
          available_at: now,
          ...(!redelivery && resetRetry),
        })
        .where(target)
        .returning(deliveryFields)
      job = updated
    }
    await recordAudit(client, retryAudit(current))
    return job
  })
}

type JobBudgets = Record<'analysis' | 'embedding', { model: string; reserved: number }>

function unblocked(client: Pool | PoolClient) {
  return or(eq(jobs.stage, 'embedding'), notExists(contextInProgress(client)))
}

const deadline = sql`case
  when ${jobs.state} = 'running' then ${jobs.lease_until}
  else ${jobs.available_at} end`

// A duplicate delivery may see an in-flight attempt. Wait out its lease so a
// crashed worker can be quarantined without starting another paid request.
async function deliveryState(db: Pool, jobId: string) {
  const store = orm(db)
  const [row] = await store
    .select({
      state: jobs.state,
      delaySeconds: sql<number>`greatest(0, ceil(extract(epoch from (${deadline} - now()))))::int`,
    })
    .from(jobs)
    .where(and(hostedTarget(store, jobId), inArray(jobs.state, ['queued', 'running'])))
  if (row?.state === 'queued' || row?.state === 'running')
    return { state: row.state, delaySeconds: row.delaySeconds }
  return { state: 'done' as const }
}

// The queue can accept a message and still report a failure. By then a worker may have
// queued the next stage, or an admin may have sent the job again. Leave both alone.
async function markUndelivered(db: Pool, { id, sync_xid }: QueuedJob) {
  await orm(db)
    .update(jobs)
    .set({ state: 'failed', error: operationalErrors.delivery })
    .where(
      and(
        eq(jobs.id, id),
        eq(jobs.sync_xid, sync_xid),
        eq(jobs.hosted, true),
        eq(jobs.state, 'queued'),
      ),
    )
}

// Compute the delay against the same clock that issued the leases. A budget change
// or released reservation wakes the worker separately, before the monthly reset.
async function nextDelay(db: Pool) {
  const [row] = await orm(db)
    .select({
      delay: sql<
        number | null
      >`ceil(extract(epoch from (min(${deadline}) - now())) * 1000)::float8`,
    })
    .from(jobs)
    .where(
      and(
        eq(jobs.hosted, false),
        or(
          eq(jobs.state, 'running'),
          and(
            inArray(jobs.state, ['queued', 'paused']),
            lt(jobs.available_at, waitForKey),
            unblocked(db),
          ),
        ),
      ),
    )
  return row.delay
}

async function claimJob(db: Pool, budgets: JobBudgets, jobId?: string) {
  return transaction(db, async (client) => {
    const store = orm(client)
    let target: SQL | undefined = eq(jobs.hosted, false)
    if (jobId !== undefined) target = hostedTarget(store, jobId)
    await holdExpired(store, target)
    // Serialize claims and budget checks, never the network request.
    const { remaining: allowance, pendingUntil } = await sharedAllowance(client)
    // Only a local worker may resume paused work or learn context from siblings.
    let eligible = and(target, eq(jobs.state, 'queued'), lte(jobs.available_at, now))
    if (jobId === undefined) {
      const affordable = (['analysis', 'embedding'] as const).filter(
        (stage) => budgets[stage].reserved <= allowance,
      )
      eligible = and(
        target,
        unblocked(client),
        or(
          and(inArray(jobs.state, ['queued', 'paused']), lte(jobs.available_at, now)),
          // A restored key may find the budget exhausted. Give that job a UTC wake.
          and(
            eq(jobs.state, 'paused'),
            or(eq(jobs.available_at, waitForKey), inArray(jobs.stage, affordable)),
          ),
        ),
      )
    }
    const [job] = await store
      .select({
        id: jobs.id,
        sticker_id: jobs.sticker_id,
        stage: jobs.stage,
        attempts: jobs.attempts,
        draft: jobs.draft,
        digest: stickers.digest,
        moving: stickers.moving,
        activeRevision: stickers.active_revision,
      })
      .from(jobs)
      .innerJoin(stickers, eq(stickers.id, jobs.sticker_id))
      .where(eligible)
      .orderBy(jobs.available_at, jobs.id)
      .limit(1)
      .for('update', { of: jobs, skipLocked: true })
    if (!job) return null
    const budget = budgets[job.stage]
    if (budget.reserved > allowance) {
      await store
        .update(jobs)
        .set({
          state: 'paused',
          error: 'Monthly AI budget exhausted.',
          available_at: sql`least(${pendingUntil}::timestamptz, (date_trunc('month', now() at time zone 'UTC') + interval '1 month') at time zone 'UTC')`,
        })
        .where(eq(jobs.id, job.id))
      return null
    }
    const attemptId = await insertUsageEvent(client, {
      operation: job.stage,
      model: budget.model,
      job_id: job.id,
      reserved: budget.reserved,
    })
    await store
      .update(jobs)
      .set({
        state: 'running',
        attempt_id: attemptId,
        attempts: sql`${jobs.attempts} + 1`,
        lease_until: sql`${now} + interval '3 minutes'`,
        error: null,
      })
      .where(eq(jobs.id, job.id))
    return { ...job, attempt_id: attemptId, hosted: jobId !== undefined }
  })
}

async function publish(
  client: PoolClient,
  job: ClaimedJob,
  vector: number[],
  embeddingModel: string,
) {
  // Copy the saved draft and version from the locked job directly into the revision.
  const {
    rows: [revision],
  } = await client.query<{ id: string }>(
    `INSERT INTO revisions(sticker_id,model,prompt_version,data,embedding,embedding_model)
     SELECT sticker_id,model,prompt_version,draft,$2,$3 FROM jobs WHERE id=$1 RETURNING id`,
    [job.id, JSON.stringify(vector), embeddingModel],
  )
  const store = orm(client)
  await store
    .update(stickers)
    .set({ active_revision: revision.id })
    .where(eq(stickers.id, job.sticker_id))
  const ids = job.draft?.characterIds
  if (ids) await publishCharacters(client, job.sticker_id, ids, job.draft?.variantIds)
  await store
    .update(jobs)
    .set({ state: 'completed', draft: null, result_revision: revision.id })
    .where(eq(jobs.id, job.id))
}

type ClaimedJob = NonNullable<Awaited<ReturnType<typeof claimJob>>>

function activeAttempt(job: ClaimedJob) {
  return and(eq(jobs.id, job.id), eq(jobs.attempt_id, job.attempt_id), eq(jobs.state, 'running'))
}

async function hasActiveLease(db: Pool, job: ClaimedJob) {
  const [lease] = await orm(db)
    .select({ id: jobs.id })
    .from(jobs)
    .where(and(activeAttempt(job), gt(jobs.lease_until, now)))
  return !!lease
}

type GeneratedContext = { setId: string; context: string }
export type JobFailure = {
  state: 'held' | 'queued' | 'failed' | 'paused'
  error: string
}

export type Completion =
  | { kind: 'failed'; failure: JobFailure; retryInSeconds: number }
  | {
      kind: 'analyzed'
      draft: Analysis
      model: string
      promptVersion: string
      generated?: GeneratedContext
    }
  | { kind: 'embedded'; vector: number[]; embeddingModel: string }

async function finishJob(
  db: Pool,
  job: ClaimedJob,
  attempt: {
    started: number
    charge?: UsageCharge
    completion: Completion
  },
) {
  const { started, charge, completion } = attempt
  await transaction(db, async (client) => {
    const store = orm(client)
    const [current] = await store
      .select({ id: jobs.id })
      .from(jobs)
      .where(activeAttempt(job))
      .for('update')
    if (!current) return

    if (!charge) {
      await store
        .delete(usageEvents)
        .where(and(eq(usageEvents.id, job.attempt_id), eq(usageEvents.outcome, 'pending')))
      await store.update(jobs).set({ attempt_id: null }).where(eq(jobs.id, job.id))
    } else {
      await settleUsageEvent(client, job.attempt_id, started, charge)
    }

    if (completion.kind === 'failed') {
      if (completion.failure.state === 'paused') {
        // A rejected local key applies to all ready jobs. Hosted deliveries are independent.
        let siblings
        if (!job.hosted)
          siblings = and(
            eq(jobs.hosted, false),
            eq(jobs.state, 'queued'),
            lte(jobs.available_at, now),
          )
        await store
          .update(jobs)
          .set({ ...completion.failure, available_at: waitForKey })
          .where(or(eq(jobs.id, job.id), siblings))
        return
      }
      await store
        .update(jobs)
        .set({
          state: completion.failure.state,
          error: completion.failure.error,
          available_at: sql`${now} + ${completion.retryInSeconds} * interval '1 second'`,
        })
        .where(eq(jobs.id, job.id))
    } else if (completion.kind === 'analyzed') {
      // A manual edit during inference always wins.
      const { generated } = completion
      if (generated) {
        await store
          .update(stickerSets)
          .set({ context: generated.context, context_source: 'auto' })
          .where(
            and(eq(stickerSets.id, generated.setId), eq(stickerSets.context_source, 'pending')),
          )
      }
      await store
        .update(jobs)
        .set({
          stage: 'embedding',
          state: 'queued',
          draft: completion.draft,
          // Only the first analysis may proceed to embedding without a decision.
          ...(job.activeRevision && {
            state: 'review' as const,
            base_revision: job.activeRevision,
            proposal: completion.draft,
            draft: null,
          }),
          model: completion.model,
          prompt_version: completion.promptVersion,
          attempts: 0,
          available_at: now,
        })
        .where(eq(jobs.id, job.id))
    } else {
      await publish(client, job, completion.vector, completion.embeddingModel)
    }
  })
}

export function createJobRepository(db: Pool, { hosted = false } = {}) {
  return {
    nextDelay: () => nextDelay(db),
    deliveryState: (jobId: string) => deliveryState(db, jobId),
    markUndelivered: (job: QueuedJob) => markUndelivered(db, job),
    enqueue: (id: string, reanalyze?: boolean) =>
      transaction(db, (client) => enqueue(client, id, reanalyze)),
    listJobs: async () => (await syncJobs(db, hosted)).items,
    syncJobs: (cursor?: string) => syncJobs(db, hosted, cursor),
    retry: (id: string, action: JobAction) => retry(db, id, action, hosted),
    retryBatch: (ids: string[]) => retryBatch(db, ids, hosted),
    async claim(budgets: JobBudgets, jobId?: string) {
      if (hosted !== (jobId !== undefined)) return null
      return claimJob(db, budgets, jobId)
    },
    hasActiveLease: (job: ClaimedJob) => hasActiveLease(db, job),
    finish: (job: ClaimedJob, attempt: Parameters<typeof finishJob>[2]) =>
      finishJob(db, job, attempt),
  }
}

export type JobRepository = ReturnType<typeof createJobRepository>
