import { eq, sql } from 'drizzle-orm'
import { orm } from '../platform/db.js'
import {
  jobs,
  stickers,
  stickerSets,
  setStickers,
  telegramStickerFiles,
} from '../platform/schema.js'
import { createReviewService } from '../services/reviews.js'
import { createReviewRepository } from '../repositories/review-store.js'
import { testDatabase } from '../testing/test-db.js'
import type { Pool } from 'pg'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { failure, success, type Result } from '../contracts/result.js'
import { createJobRepository } from '../repositories/job-store.js'
import { createAnalysisBatchRepository } from '../repositories/analysis-batch-store.js'
import { createAuditRepository } from '../repositories/audit-store.js'
import { createContextRepository } from '../repositories/context-store.js'
import { createImportRepository } from '../repositories/import-store.js'
import { createLibraryRepository } from '../repositories/library-store.js'
import { createUsageRepository } from '../repositories/usage-store.js'
import { createAnalysisBatchService } from '../services/analysis-batch.js'
import {
  createDelivery,
  createJobConsumer,
  QueueUnavailable,
  RetryDelivery,
} from '../services/hosted-analysis.js'
import { createJobService, type AnalysisProvider } from '../services/jobs.js'
import { analysisEstimate, createUsageService } from '../services/usage.js'
import { jobSchema, revisionSchema, usageSchema } from '../http/schemas.js'

let db: Pool
let queue: ReturnType<typeof createJobService>
let ledger: ReturnType<typeof createUsageService>
let history: ReturnType<typeof createLibraryRepository>['history']
beforeAll(async () => {
  db = await testDatabase()
  queue = workerService(provider(), frames)
  ledger = createUsageService(createUsageRepository(db))
  history = createLibraryRepository(db).history
})
afterAll(async () => {
  await db.end()
})
beforeEach(async () => {
  await db.query('TRUNCATE stickers CASCADE')
  await db.query('TRUNCATE usage_events')
  await ledger.configure({ budget: 1000000, toolLimit: 5 })
})

async function sticker() {
  return (
    await db.query<{ id: string }>(
      `INSERT INTO stickers (digest,format,moving,manual_tags) VALUES (gen_random_uuid()::text,'png',false,ARRAY['custom']) RETURNING id`,
    )
  ).rows[0].id
}

const data = {
  description: 'Waving',
  text: 'Hello!',
  characters: ['cat'],
  actions: ['wave'],
  emotions: [],
  intent: ['greeting'],
  tags: ['hello'],
  keywords: { en: ['wave'], 'zh-TW': ['揮手'], 'zh-CN': ['挥手'], ja: ['手を振る'] },
  motion: null,
}
const frames = async () => [Buffer.from('image')]
function provider() {
  return {
    analyze: vi.fn(async () => ({ value: data, inputTokens: 100, outputTokens: 40 })),
    embed: vi.fn(async () => ({ value: Array(256).fill(0.1), inputTokens: 50 })),
  }
}
function workerService(ai: AnalysisProvider, read: (digest: string) => Promise<Buffer[]>) {
  return createJobService(createJobRepository(db), createContextRepository(db), ai, read)
}

function runNext(ai: AnalysisProvider, read: (digest: string) => Promise<Buffer[]>) {
  return workerService(ai, read).runNext()
}

function valueOf<T>(result: Result<T>): T {
  if (!result.ok) throw new Error('Expected a successful result: ' + result.reason)
  return result.value
}

const json = (value: unknown) => JSON.parse(JSON.stringify(value))

test('sticker sync follows edits and file reassignments, then resets on deletion', async () => {
  const library = createLibraryRepository(db)
  const store = orm(db)
  const first = await sticker()
  const second = await sticker()
  const third = await sticker()
  const initial = await library.syncStickers()
  expect(initial.reset).toBe(true)
  expect(initial.items).toEqual(await library.listStickers())
  await library.setTags(first, ['edited'])
  const edited = await library.syncStickers(initial.cursor)
  expect(edited.reset).toBe(false)
  expect(edited.items).toEqual([expect.objectContaining({ id: first, manual_tags: ['edited'] })])
  await store.insert(telegramStickerFiles).values({
    file_unique_id: 'unique',
    file_id: 'file',
    sticker_id: first,
  })
  const added = await library.syncStickers(edited.cursor)
  expect(added.items).toEqual([expect.objectContaining({ id: first, telegramBacked: true })])
  await store.update(telegramStickerFiles).set({ sticker_id: first })
  expect((await library.syncStickers(added.cursor)).items).toEqual([])
  await store.update(telegramStickerFiles).set({ sticker_id: second })
  const moved = await library.syncStickers(added.cursor)
  expect(moved.items).toHaveLength(2)
  expect(moved.items).toContainEqual(expect.objectContaining({ id: first, telegramBacked: false }))
  expect(moved.items).toContainEqual(expect.objectContaining({ id: second, telegramBacked: true }))
  await store.delete(stickers).where(eq(stickers.id, third))
  const removed = await library.syncStickers(moved.cursor)
  expect(removed.reset).toBe(true)
  expect(removed.items).toEqual(await library.listStickers())
  expect(await library.syncStickers(removed.cursor)).toMatchObject({ reset: false, items: [] })
  expect(await library.syncStickers('999999999999999999')).toMatchObject({
    reset: true,
    items: removed.items,
  })
})

test('job sync breaks ties at the millisecond precision sent to the dashboard', async () => {
  const first = '00000000-0000-4000-8000-000000000001'
  const second = '00000000-0000-4000-8000-000000000002'
  await orm(db)
    .insert(jobs)
    .values([
      { id: first, sticker_id: await sticker(), created_at: sql`'2026-01-01 00:00:00.000100+00'` },
      { id: second, sticker_id: await sticker(), created_at: sql`'2026-01-01 00:00:00.000900+00'` },
    ])
  const { items } = await queue.syncJobs()
  expect(items.map((job) => job.id)).toEqual([first, second])
})

test('sync sends only the completed job and its published sticker, never the draft', async () => {
  const library = createLibraryRepository(db)
  const id = await sticker()
  await queue.enqueue(await sticker())
  await queue.runNext()
  await queue.runNext()
  const job = valueOf(await queue.enqueue(id))
  const catalog = await library.syncStickers()
  const pending = await queue.syncJobs()
  expect(await queue.runNext()).toBe(true)
  expect(await library.syncStickers(catalog.cursor)).toMatchObject({ reset: false, items: [] })
  expect(await queue.runNext()).toBe(true)
  const finished = await queue.syncJobs(pending.cursor)
  expect(finished.reset).toBe(false)
  expect(finished.items).toEqual([expect.objectContaining({ id: job.id, state: 'completed' })])
  const published = await library.syncStickers(catalog.cursor)
  expect(published.reset).toBe(false)
  expect(published.items).toHaveLength(1)
  expect(published.items[0]).toMatchObject({ id, summary: { text: data.text } })
})

test('traces each batch sticker and review without copying the proposal or edits', async () => {
  const id = await sticker()
  const outside = await sticker()
  const audit = createAuditRepository(db)
  const batch = createAnalysisBatchRepository(db)
  const scope = { type: 'sticker' as const, id, stickerIds: [id, id, outside] }
  const [{ id: jobId }] = await batch.confirm(scope)
  const { items } = await audit.list({ limit: 2 })
  const batchId = items[0].changes.batchId
  expect(batchId).toEqual(expect.any(String))
  expect(items).toMatchObject([
    {
      action: 'analysis.request',
      targetId: outside,
      outcome: 'skipped',
      changes: { batchId, jobId: null },
    },
    {
      action: 'analysis.request',
      targetId: id,
      outcome: 'success',
      changes: { batchId, jobId },
    },
  ])
  expect(await batch.confirm(scope)).toEqual([])
  await queue.runNext()
  await queue.runNext()
  const baseRevisionId = (await history(id))[0].id
  const reviews = createReviewService(createReviewRepository(db))
  const target = { stickerId: id, baseRevisionId }
  const { id: reviewId } = valueOf(
    await reviews.submit({ ...target, edits: { text: 'Private edit' } }),
  )
  valueOf(
    await reviews.submit({
      ...target,
      reviewId,
      action: 'merge',
      fromCandidate: ['text'],
      edits: { description: 'Manual change' },
    }),
  )
  const events = (await audit.list({ targetId: id, limit: 10 })).items
  expect(events).toMatchObject([
    {
      action: 'review.merge',
      changes: { reviewId, baseRevisionId, fromCandidate: ['text'], editedFields: ['description'] },
    },
    { action: 'review.edit', changes: { reviewId, baseRevisionId, editedFields: ['text'] } },
    { action: 'analysis.request', outcome: 'skipped' },
    { action: 'analysis.request', outcome: 'success' },
  ])
  expect(JSON.stringify(events)).not.toMatch(/Private edit|Manual change|Waving/)
})

test('publishes only complete revisions and reuses the saved draft on embedding retry', async () => {
  const id = await sticker()
  const ai = provider()
  ai.analyze.mockResolvedValueOnce({
    value: { ...data, description: 'A cat waving' },
    inputTokens: 100,
    outputTokens: 40,
  })
  const first = valueOf(await queue.enqueue(id))
  expect(await queue.enqueue(id)).toEqual(failure('conflict'))
  await runNext(ai, frames)
  expect(await history(id)).toEqual([])
  await runNext(ai, frames)
  expect(await queue.enqueue(id)).toEqual(failure('conflict'))
  expect(await queue.retry(first.id, 'retry')).toEqual(failure('conflict'))
  const second = valueOf(await queue.enqueue(id, true))
  await runNext(ai, frames)
  expect(await runNext(ai, frames)).toBe(false)
  const reviews = createReviewService(createReviewRepository(db))
  valueOf(
    await reviews.submit({
      stickerId: id,
      reviewId: second.id,
      baseRevisionId: (await history(id))[0].id,
      action: 'accept',
    }),
  )
  ai.embed.mockResolvedValueOnce({ value: [0], inputTokens: 50 })
  await runNext(ai, frames)
  expect((await history(id)).map((r) => r.active)).toEqual([true])
  expect(valueOf(await queue.retry(second.id, 'retry'))).toMatchObject({ stage: 'embedding' })
  await runNext(ai, frames)
  const revisions = revisionSchema.array().parse(json(await history(id)))
  expect(revisions.map((r) => r.active)).toEqual([true, false])
  expect(revisions[0].data).toEqual(data)
  expect(revisions[0].prompt_version).toBe('10')
  expect(ai.embed).toHaveBeenLastCalledWith(JSON.stringify({ ...data, keywords: undefined }))
  expect(ai.analyze).toHaveBeenCalledTimes(2)
  expect(ai.embed).toHaveBeenCalledTimes(3)
  expect((await db.query('SELECT manual_tags FROM stickers')).rows[0].manual_tags).toEqual([
    'custom',
  ])
  expect(jobSchema.array().parse(json(await queue.listJobs()))).toHaveLength(2)
})

test('a paid query fits only in the unused part of a pending analysis budget', async () => {
  const ai = provider()
  await ledger.configure({ budget: analysisEstimate, toolLimit: 2 })
  expect(await ledger.settings()).toEqual({
    budget: analysisEstimate,
    toolLimit: 2,
    dailySearchLimit: 5,
  })
  await queue.enqueue(await sticker())
  await queue.enqueue(await sticker())
  let resume!: () => void
  let signal!: () => void
  const pending = new Promise<void>((resolve) => {
    resume = resolve
  })
  const started = new Promise<void>((resolve) => {
    signal = resolve
  })
  const work = runNext(ai, async () => {
    signal()
    await pending
    return frames()
  })
  await started
  expect(await runNext(ai, frames)).toBe(false)
  expect((await queue.listJobs()).map((j) => j.state).sort()).toEqual(['paused', 'running'])
  expect(await ledger.metered('query', async () => ({ value: 'ok', inputTokens: 1 }))).toBe('ok')
  const blocked = vi.fn()
  await expect(ledger.metered('query', blocked)).rejects.toThrow('Monthly AI budget')
  expect(blocked).not.toHaveBeenCalled()
  resume()
  await work
  await ledger.configure({ budget: 100000 })
  while (await runNext(ai, frames)) {
    /* Drain the simulated queue. */
  }
  expect(ai.analyze).toHaveBeenCalledTimes(2)
  expect((await queue.listJobs()).every((j) => j.state === 'completed')).toBe(true)
})

test('an unavailable key pauses ready jobs without a polling loop and a key change resumes them', async () => {
  const ai = provider()
  await queue.enqueue(await sticker())
  await queue.enqueue(await sticker())
  ai.analyze.mockRejectedValueOnce(Object.assign(new Error('No key'), { name: 'NoUsableKey' }))
  expect(await runNext(ai, frames)).toBe(false)
  expect((await queue.listJobs()).map((j) => j.state)).toEqual(['paused', 'paused'])
  expect(await createJobRepository(db).nextDelay()).toBeNull()
  expect((await ledger.usage()).held).toEqual([])
  expect(ai.analyze).toHaveBeenCalledOnce()
  await ledger.configure({ budget: 0 })
  expect(await runNext(ai, frames)).toBe(false)
  expect(await createJobRepository(db).nextDelay()).toBeGreaterThan(0)
  await ledger.configure({ budget: 1000000 })
  while (await runNext(ai, frames)) {
    // Simulate a worker wake after a new key is configured.
  }
  expect((await queue.listJobs()).every((j) => j.state === 'completed')).toBe(true)
})

test('holds ambiguous requests until reconciliation and accepts settlement once', async () => {
  const ai = provider()
  const job = valueOf(await queue.enqueue(await sticker()))
  ai.analyze.mockRejectedValueOnce(
    Object.assign(new Error('private data'), { name: 'TimeoutError' }),
  )
  await runNext(ai, frames)
  expect(await queue.retry(job.id, 'retry')).toEqual(failure('conflict'))
  expect(await runNext(ai, frames)).toBe(false)
  expect(await createJobRepository(db).nextDelay()).toBeNull()
  const report = usageSchema.parse(json(await ledger.usage()))
  expect(report.daily[0]).toMatchObject({
    calls: 1,
    cost: null,
    unknown_costs: 1,
    outcome: 'uncertain',
  })
  const attempt = report.held[0]
  expect(attempt.reserved).toBeGreaterThan(0)
  expect(await ledger.reconcile(attempt.id, 10)).toEqual(success({ ok: true }))
  expect(await ledger.reconcile(attempt.id, 100)).toEqual(failure('conflict'))
  expect((await ledger.usage()).monthly[0]).toMatchObject({ cost: 10, reserved: 0 })
  expect(valueOf(await queue.retry(job.id, 'retry'))).toMatchObject({ state: 'queued' })
})

test('a budget pause schedules the UTC reset and reconciliation can release it earlier', async () => {
  const repository = createJobRepository(db)
  const ai = provider()
  await ledger.configure({ budget: analysisEstimate })
  const reservation = await createUsageRepository(db).reserveDraft('test', analysisEstimate)
  if (!reservation) throw new Error('Missing reservation')
  await createUsageRepository(db).settleDraft(reservation, Date.now(), {
    outcome: 'uncertain',
    cost: null,
    input_tokens: null,
    output_tokens: null,
  })
  await queue.enqueue(await sticker())
  expect(await runNext(ai, frames)).toBe(false)
  expect((await queue.listJobs())[0].state).toBe('paused')
  const date = new Date()
  const reset = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1)
  const delay = await repository.nextDelay()
  expect(delay).not.toBeNull()
  expect(Math.abs(Date.now() + Number(delay) - reset)).toBeLessThan(2000)
  expect(await ledger.reconcile(reservation, 0)).toEqual(success({ ok: true }))
  const { items } = await createAuditRepository(db).list({ limit: 5 })
  expect(items).toMatchObject([
    { action: 'usage.reconcile', targetId: reservation, changes: { cost: 0 } },
    { action: 'analysis.request' },
    { action: 'character.draft', targetId: reservation, outcome: 'failed' },
    { action: 'character.draft.reserve', targetId: reservation },
    { action: 'settings.update', changes: { previousBudget: 1000000, budget: analysisEstimate } },
  ])
  expect(await runNext(ai, frames)).toBe(true)
  expect(ai.analyze).toHaveBeenCalledOnce()
})

test('distinguishes missing usage from zero and stores no provider error body', async () => {
  await ledger.metered('agent', async () => ({ value: 'ok' }))
  await ledger.metered('query', async () => ({ value: [], inputTokens: 0 }))
  await expect(
    ledger.metered('agent', async () => {
      throw new Error('secret')
    }),
  ).rejects.toThrow()
  const report = usageSchema.parse(json(await ledger.usage()))
  expect(report.daily.find((r) => r.operation === 'query')?.cost).toBe(0)
  expect(report.monthly.filter((r) => r.operation === 'agent').map((r) => r.cost)).toEqual([
    null,
    null,
  ])
  expect(JSON.stringify(report)).not.toContain('secret')
})

test('backs off rate limits twice and requires an explicit retry after the third attempt', async () => {
  const ai = provider()
  const job = valueOf(await queue.enqueue(await sticker()))
  ai.analyze.mockRejectedValue(Object.assign(new Error('Rate limit'), { statusCode: 429 }))
  for (let n = 0; n < 3; n++) {
    await db.query('UPDATE jobs SET available_at=now() WHERE id=$1', [job.id])
    expect(await runNext(ai, frames)).toBe(true)
    expect(await runNext(ai, frames)).toBe(false)
    const delay = await createJobRepository(db).nextDelay()
    if (n < 2) {
      expect(delay).toBeGreaterThan(0)
      expect(delay).toBeLessThanOrEqual(2 ** n * 1000)
    } else expect(delay).toBeNull()
  }
  expect((await queue.listJobs())[0]).toMatchObject({ state: 'failed', attempts: 3 })
  expect((await ledger.usage()).daily[0]).toMatchObject({ cost: 0, calls: 3 })
  expect(valueOf(await queue.retry(job.id, 'retry'))).toMatchObject({ state: 'queued' })
})

test('expired leases do not authorize a second paid call or stale publication', async () => {
  const ai = provider()
  const id = await sticker()
  const job = valueOf(await queue.enqueue(id))
  await runNext(ai, async () => {
    expect(await createJobRepository(db).nextDelay()).toBeGreaterThan(170_000)
    await db.query("UPDATE jobs SET lease_until=now()-interval '1 minute' WHERE id=$1", [job.id])
    expect(await runNext(ai, frames)).toBe(false)
    return frames()
  })
  expect((await queue.listJobs())[0].state).toBe('held')
  expect(await history(id)).toEqual([])
  expect((await ledger.usage()).held).toHaveLength(1)
})

test('frame preparation failures leave no paid attempts and allow a safe retry', async () => {
  const ai = provider()
  const job = valueOf(await queue.enqueue(await sticker()))
  await runNext(ai, async () => [])
  expect(ai.analyze).not.toHaveBeenCalled()
  expect((await ledger.usage()).daily).toHaveLength(0)
  expect(valueOf(await queue.retry(job.id, 'retry'))).toMatchObject({ state: 'queued' })
  await runNext(ai, frames)
  expect(ai.analyze).toHaveBeenCalledTimes(1)
})

test('learns a set once from approved siblings and inherits only effective collection hints', async () => {
  const first = await sticker()
  const second = await sticker()
  const privateId = await sticker()
  const {
    rows: [set],
  } = await db.query("INSERT INTO sticker_sets(name) VALUES ('Rail') RETURNING id")
  await db.query('INSERT INTO set_stickers VALUES ($1,$2),($1,$3),($1,$4)', [
    set.id,
    first,
    second,
    privateId,
  ])
  const {
    rows: [series, excluded, direct],
  } = await db.query(
    "INSERT INTO collections(name,context) VALUES ('Series','Birds'),('Excluded','Wrong'),('Direct','Station') RETURNING id",
  )
  await db.query('INSERT INTO collection_sets VALUES ($1,$3),($2,$3)', [
    series.id,
    excluded.id,
    set.id,
  ])
  await db.query("INSERT INTO overrides VALUES ($1,$2,'exclude'),($3,$2,'include')", [
    excluded.id,
    first,
    direct.id,
  ])
  await queue.enqueue(first)
  await queue.enqueue(second)
  await db.query("UPDATE jobs SET available_at=now()-interval '1 minute' WHERE sticker_id=$1", [
    first,
  ])
  const ai = provider()
  const analyze = vi.fn(async () => ({
    value: data,
    setContext: 'Two conductors',
    inputTokens: 30,
    outputTokens: 10,
  }))
  const read = vi.fn(async (digest: string) => [Buffer.from(digest)])
  const worker = () => runNext({ ...ai, analyze }, read)
  await worker()
  const {
    rows: [other],
  } = await db.query('SELECT digest FROM stickers WHERE id=$1', [second])
  expect(analyze).toHaveBeenCalledWith(expect.any(Array), {
    sets: [{ name: 'Rail', context: '', source: 'pending' }],
    collections: [
      { name: 'Direct', context: 'Station' },
      { name: 'Series', context: 'Birds' },
    ],
    generate: { name: 'Rail', samples: [Buffer.from(other.digest)] },
  })
  await worker()
  expect(analyze).toHaveBeenLastCalledWith(expect.any(Array), {
    sets: [{ name: 'Rail', context: 'Two conductors', source: 'auto' }],
    collections: [
      { name: 'Excluded', context: 'Wrong' },
      { name: 'Series', context: 'Birds' },
    ],
  })
  expect(read).toHaveBeenCalledTimes(3)
  expect(analyze).toHaveBeenCalledTimes(2)
  expect((await ledger.usage()).monthly[0].calls).toBe(2)
})

test('a manual correction wins even when automatic context is already in flight', async () => {
  const id = await sticker()
  const {
    rows: [set],
  } = await db.query("INSERT INTO sticker_sets(name) VALUES ('Winter') RETURNING id")
  await db.query('INSERT INTO set_stickers VALUES ($1,$2)', [set.id, id])
  await queue.enqueue(id)
  const analyze = async () => {
    await db.query(
      "UPDATE sticker_sets SET context_source='manual',context='Penguin' WHERE id=$1",
      [set.id],
    )
    return { value: data, setContext: 'Panda', inputTokens: 30, outputTokens: 10 }
  }
  await runNext({ ...provider(), analyze }, frames)
  const {
    rows: [current],
  } = await db.query('SELECT context,context_source FROM sticker_sets WHERE id=$1', [set.id])
  expect(current).toEqual({ context: 'Penguin', context_source: 'manual' })
})

async function telegramSticker(digest: string, moving = false) {
  const store = orm(db)
  const [item] = await store.insert(stickers).values({ digest, moving, format: 'webp' }).returning()
  await store
    .insert(telegramStickerFiles)
    .values({ sticker_id: item.id, file_id: digest, file_unique_id: digest })
  return item.id
}

async function telegramJob(digest: string, { moving = false, hosted = true } = {}) {
  const sticker_id = await telegramSticker(digest, moving)
  const [job] = await orm(db).insert(jobs).values({ sticker_id, hosted }).returning()
  return job
}

async function savedJob(id: string) {
  const [job] = await orm(db).select().from(jobs).where(eq(jobs.id, id))
  return job
}

test('a hosted delivery may claim only the selected still and never sends sibling images', async () => {
  const repository = createJobRepository(db, { hosted: true })
  const ai = provider()
  const read = vi.fn(frames)
  const worker = createJobService(repository, createContextRepository(db), ai, read)
  const sibling = await telegramJob('sibling')
  const chosen = await telegramJob('chosen')
  const animated = await telegramJob('animated', { moving: true })
  const store = orm(db)
  const [legacy] = await store
    .insert(stickers)
    .values({ digest: 'local', moving: false, format: 'webp' })
    .returning()
  const [localJob] = await store
    .insert(jobs)
    .values({ sticker_id: legacy.id, hosted: true })
    .returning()
  const [set] = await store.insert(stickerSets).values({ name: 'Commuters' }).returning()
  await store
    .insert(setStickers)
    .values([chosen, sibling].map(({ sticker_id }) => ({ set_id: set.id, sticker_id })))

  expect(await worker.runNext()).toBe(false)
  expect(await worker.runNext(localJob.id)).toBe(false)
  expect(await worker.runNext(animated.id)).toBe(false)
  expect(await repository.deliveryState(animated.id)).toEqual({ state: 'done' })
  await store.update(jobs).set({ state: 'failed' }).where(eq(jobs.id, animated.id))
  expect(await worker.retry(animated.id, 'retry')).toEqual(failure('conflict'))
  expect(await worker.runNext(chosen.id)).toBe(true)
  expect(read).toHaveBeenCalledExactlyOnceWith('chosen')
  expect(ai.analyze).toHaveBeenCalledExactlyOnceWith(expect.any(Array), {
    sets: [{ name: 'Commuters', context: '', source: 'pending' }],
    collections: [],
  })
  expect(await repository.deliveryState(chosen.id)).toEqual({ state: 'queued', delaySeconds: 0 })
  expect(await worker.runNext(chosen.id)).toBe(true)
  expect(await worker.runNext(chosen.id)).toBe(false)
  expect(ai.embed).toHaveBeenCalledOnce()
  expect(await repository.deliveryState(chosen.id)).toEqual({ state: 'done' })
  expect(await repository.deliveryState(sibling.id)).toEqual({ state: 'queued', delaySeconds: 0 })
})

test('a held or paused hosted delivery cannot affect another job or trigger a second charge', async () => {
  const repository = createJobRepository(db, { hosted: true })
  const ai = provider()
  const worker = createJobService(repository, createContextRepository(db), ai, frames)
  const waiting = await telegramJob('waiting')
  const chosen = await telegramJob('chosen')
  ai.analyze.mockRejectedValueOnce(Object.assign(new Error('No key'), { name: 'NoUsableKey' }))
  expect(await worker.runNext(chosen.id)).toBe(false)
  expect(await worker.runNext(chosen.id)).toBe(false)
  expect(await repository.deliveryState(chosen.id)).toEqual({ state: 'done' })
  expect(await repository.deliveryState(waiting.id)).toMatchObject({ state: 'queued' })
  expect(ai.analyze).toHaveBeenCalledOnce()

  valueOf(await worker.retry(chosen.id, 'retry'))
  const queued = await savedJob(chosen.id)
  // Simulate the worker disappearing after reservation but before settlement.
  const cost = { model: 'mock', reserved: analysisEstimate }
  await repository.claim({ analysis: cost, embedding: cost }, chosen.id)
  await repository.markUndelivered(queued)
  const lease = await repository.deliveryState(chosen.id)
  expect(lease.state).toBe('running')
  expect(lease.delaySeconds).toBeGreaterThan(170)
  expect(await worker.runNext(chosen.id)).toBe(false)
  await orm(db)
    .update(jobs)
    .set({ lease_until: new Date(0) })
    .where(eq(jobs.id, chosen.id))
  expect(await repository.deliveryState(chosen.id)).toEqual({ state: 'running', delaySeconds: 0 })
  expect(await queue.runNext()).toBe(false)
  expect(await createJobRepository(db).nextDelay()).toBeNull()
  expect(await worker.runNext(waiting.id)).toBe(true)
  expect(await repository.deliveryState(chosen.id)).toMatchObject({ state: 'running' })
  expect(await worker.runNext(chosen.id)).toBe(false)
  expect(await worker.retry(chosen.id, 'retry')).toEqual(failure('conflict'))
  expect(await worker.runNext(chosen.id)).toBe(false)
  expect((await ledger.usage()).held).toHaveLength(1)
  expect(ai.analyze).toHaveBeenCalledTimes(2)
})

test('local and hosted claims stay separate until an explicit retry transfers ownership', async () => {
  const hosted = createJobRepository(db, { hosted: true })
  const local = createJobRepository(db)
  const waiting = await telegramJob('hosted')
  expect(await local.nextDelay()).toBeNull()
  expect(await queue.runNext(waiting.id)).toBe(false)
  expect(await queue.runNext()).toBe(false)

  const original = await telegramJob('local', { hosted: false })
  const ai = provider()
  const cloud = createJobService(hosted, createContextRepository(db), ai, frames)
  expect(await cloud.runNext(original.id)).toBe(false)
  await hosted.markUndelivered(original)
  ai.analyze.mockRejectedValueOnce(Object.assign(new Error('No key'), { name: 'NoUsableKey' }))
  expect(await runNext(ai, frames)).toBe(false)
  expect(await hosted.deliveryState(waiting.id)).toMatchObject({ state: 'queued' })
  expect(await cloud.retry(original.id, 'retry')).toMatchObject({ ok: true })
  expect(await queue.runNext()).toBe(false)
  expect(await cloud.runNext(original.id)).toBe(true)

  await hosted.markUndelivered(waiting)
  valueOf(await queue.retry(waiting.id, 'retry'))
  expect(await cloud.runNext(waiting.id)).toBe(false)
  expect(await queue.runNext()).toBe(true)
  expect((await local.listJobs()).find((row) => row.id === waiting.id)).toMatchObject({
    stage: 'embedding',
  })
})

test('a waiting sticker cannot be redelivered while the hosted queue is progressing', async () => {
  const hosted = createJobRepository(db, { hosted: true })
  const running = await telegramJob('first')
  const waiting = await telegramJob('second')
  const store = orm(db)
  await store
    .update(jobs)
    .set({ available_at: new Date(0) })
    .where(eq(jobs.id, waiting.id))
  const cost = { model: 'mock', reserved: analysisEstimate }
  await hosted.claim({ analysis: cost, embedding: cost }, running.id)
  const listed = async () => (await hosted.listJobs()).find((row) => row.id === waiting.id)
  expect(await listed()).toMatchObject({ redeliverable: false })
  expect(await hosted.retry(waiting.id, 'resume')).toBeNull()
  await store.update(jobs).set({ state: 'completed' }).where(eq(jobs.id, running.id))
  expect(await listed()).toMatchObject({ redeliverable: false })
  const beforeExpiry = await hosted.syncJobs()
  await store
    .update(jobs)
    .set({ lease_until: new Date(0) })
    .where(eq(jobs.id, running.id))
  expect(await listed()).toMatchObject({ redeliverable: true })
  // The waiting row itself never changed. It must still be sent while the retry is available.
  const afterExpiry = await hosted.syncJobs(beforeExpiry.cursor)
  expect(afterExpiry.reset).toBe(false)
  const unchanged = await hosted.syncJobs(afterExpiry.cursor)
  expect(unchanged.items).toEqual([
    expect.objectContaining({ id: waiting.id, redeliverable: true }),
  ])
})

test('manual redelivery only rescues stalled hosted jobs and retains attempts and charges', async () => {
  const hosted = createJobRepository(db, { hosted: true })
  const send = vi.fn(async () => {})
  const ai = provider()
  const worker = createJobService(hosted, createContextRepository(db), ai, frames, undefined, send)
  const local = await telegramJob('local', { hosted: false })
  const chosen = await telegramJob('approved')
  expect(await worker.retry(chosen.id, 'resume')).toEqual(failure('conflict'))
  const store = orm(db)
  await store.update(jobs).set({ available_at: new Date(0), attempts: 2 })
  const list = async (id: string) => (await worker.listJobs()).find((row) => row.id === id)
  expect(await list(local.id)).toMatchObject({ redeliverable: false })
  expect(await list(chosen.id)).toMatchObject({ redeliverable: true })
  expect(await worker.retry(local.id, 'resume')).toEqual(failure('conflict'))
  expect(await queue.retry(chosen.id, 'resume')).toEqual(failure('conflict'))
  expect(valueOf(await worker.retry(chosen.id, 'resume'))).toMatchObject({
    state: 'queued',
    attempts: 2,
  })
  expect(await worker.retry(chosen.id, 'resume')).toEqual(failure('conflict'))
  expect(await list(chosen.id)).toMatchObject({ redeliverable: false })
  const resumed = await savedJob(chosen.id)
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: chosen.id }))
  await hosted.markUndelivered(resumed)
  expect(await list(chosen.id)).toMatchObject({ state: 'failed', attempts: 2 })
  valueOf(await worker.retry(chosen.id, 'retry'))

  const cost = { model: 'mock', reserved: analysisEstimate }
  const lease = await hosted.claim({ analysis: cost, embedding: cost }, chosen.id)
  expect(await worker.retry(chosen.id, 'check')).toEqual(failure('conflict'))
  await store
    .update(jobs)
    .set({ lease_until: new Date(0) })
    .where(eq(jobs.id, chosen.id))
  expect(await list(chosen.id)).toMatchObject({ redeliverable: true })
  expect(valueOf(await worker.retry(chosen.id, 'check'))).toMatchObject({
    state: 'held',
    attempt_id: lease?.attempt_id,
    attempts: 1,
  })
  expect(await list(chosen.id)).toMatchObject({ redeliverable: false })
  expect(send).toHaveBeenCalledTimes(2)
  expect(await worker.retry(chosen.id, 'retry')).toEqual(failure('conflict'))
  expect(await worker.runNext(chosen.id)).toBe(false)
  expect(ai.analyze).not.toHaveBeenCalled()
  expect((await ledger.usage()).held).toMatchObject([
    { id: lease?.attempt_id, reserved: analysisEstimate },
  ])
})

const lostResponse = new Error('Lost response')

// Run the hosted workflows against a simulated queue. It can accept a message and still
// report a failure, even long after a worker has taken the job.
function hostedQueue() {
  const repository = createJobRepository(db, { hosted: true })
  const send = vi.fn<(jobId: string) => Promise<void>>().mockResolvedValue(undefined)
  const deliver = createDelivery(repository, send)
  const ai = provider()
  const contexts = createContextRepository(db)
  const worker = createJobService(repository, contexts, ai, frames, undefined, deliver)
  const batches = createAnalysisBatchRepository(db, { hosted: true })
  const batch = createAnalysisBatchService(batches, deliver)
  const reviews = createReviewService(createReviewRepository(db, { hosted: true }), deliver)
  const confirm = (id: string, revisionId?: string) =>
    batch.confirm({
      type: 'sticker',
      id,
      stickerIds: [id],
      ...(revisionId && { reanalyze: true, revisionIds: { [id]: revisionId } }),
    })
  // Hold the answer to one message until the test lets it fail.
  async function sendLate(start: () => Promise<unknown>) {
    let fail!: () => void
    const answer = new Promise<void>((_, reject) => {
      fail = () => reject(lostResponse)
    })
    send.mockClear()
    send.mockReturnValueOnce(answer)
    const delivery = start()
    await vi.waitFor(() => expect(send).toHaveBeenCalledOnce())
    async function failLate() {
      fail()
      await expect(delivery).rejects.toThrow(QueueUnavailable)
    }
    return { jobId: send.mock.calls[0][0], failLate }
  }
  const read = async (id: string) => (await worker.listJobs()).find((job) => job.id === id)
  const consume = createJobConsumer(worker, repository)
  return { ai, send, repository, worker, reviews, confirm, sendLate, read, consume }
}

test('a failed delivery stops its job and keeps a saved draft for the next retry', async () => {
  const { ai, send, worker, confirm, read } = hostedQueue()
  const undelivered = { state: 'failed', error: 'Queue delivery failed. Retry this job.' }
  const id = await telegramSticker('undelivered')
  send.mockRejectedValueOnce(lostResponse)
  await expect(confirm(id)).rejects.toThrow(QueueUnavailable)
  const [[jobId]] = send.mock.calls
  expect(await read(jobId)).toMatchObject({ ...undelivered, stage: 'analysis' })
  expect(await worker.runNext(jobId)).toBe(false)
  valueOf(await worker.retry(jobId, 'retry'))
  ai.embed.mockRejectedValueOnce(new Error('Invalid response'))
  expect(await worker.runNext(jobId)).toBe(true)
  expect(await worker.runNext(jobId)).toBe(true)
  send.mockRejectedValueOnce(lostResponse)
  await expect(worker.retry(jobId, 'retry')).rejects.toThrow(QueueUnavailable)
  expect(await read(jobId)).toMatchObject({ ...undelivered, stage: 'embedding' })
  valueOf(await worker.retry(jobId, 'retry'))
  expect(await worker.runNext(jobId)).toBe(true)
  expect(await read(jobId)).toMatchObject({ state: 'completed' })
  expect(ai.analyze).toHaveBeenCalledOnce()
})

test('a late delivery failure leaves embedding to the worker that finished the analysis', async () => {
  const { ai, worker, confirm, sendLate, read } = hostedQueue()
  const id = await telegramSticker('accepted')
  const { jobId, failLate } = await sendLate(() => confirm(id))
  expect(await worker.runNext(jobId)).toBe(true)
  await failLate()
  expect(await read(jobId)).toMatchObject({ state: 'queued', stage: 'embedding', error: null })
  expect(await worker.runNext(jobId)).toBe(true)
  expect(await worker.runNext(jobId)).toBe(false)
  expect(await read(jobId)).toMatchObject({ state: 'completed' })
  expect(await history(id)).toMatchObject([{ active: true }])
  expect(ai.analyze).toHaveBeenCalledOnce()
  expect(ai.embed).toHaveBeenCalledOnce()
  const { monthly, held } = await ledger.usage()
  expect(held).toEqual([])
  expect(monthly).toMatchObject([
    { operation: 'analysis', outcome: 'success', calls: 1, reserved: 0 },
    { operation: 'embedding', outcome: 'success', calls: 1, reserved: 0 },
  ])
})

test('a late delivery failure cannot cancel a retry scheduled after a rate limit', async () => {
  const { ai, worker, confirm, sendLate, read } = hostedQueue()
  const id = await telegramSticker('limited')
  const { jobId, failLate } = await sendLate(() => confirm(id))
  ai.analyze.mockRejectedValueOnce(Object.assign(new Error('Rate limit'), { statusCode: 429 }))
  expect(await worker.runNext(jobId)).toBe(true)
  const scheduled = { state: 'queued', attempts: 1, error: 'Rate limited. Retry scheduled.' }
  expect(await read(jobId)).toMatchObject(scheduled)
  await failLate()
  expect(await read(jobId)).toMatchObject(scheduled)
  await orm(db)
    .update(jobs)
    .set({ available_at: new Date(0) })
  expect(await worker.runNext(jobId)).toBe(true)
  expect(await worker.runNext(jobId)).toBe(true)
  expect(await read(jobId)).toMatchObject({ state: 'completed' })
  expect(ai.analyze).toHaveBeenCalledTimes(2)
  expect(ai.embed).toHaveBeenCalledOnce()
})

test('a late delivery failure cannot cancel a newer delivery of the same job', async () => {
  const { ai, send, worker, confirm, sendLate, read } = hostedQueue()
  const id = await telegramSticker('resumed')
  const first = await sendLate(() => confirm(id))
  const { jobId } = first
  const stall = () =>
    orm(db)
      .update(jobs)
      .set({ available_at: new Date(0) })
  // No worker has claimed the job for three minutes, so an admin sends it again.
  await stall()
  const second = await sendLate(() => worker.retry(jobId, 'resume'))
  await first.failLate()
  const waiting = { state: 'queued', stage: 'analysis', attempts: 0, error: null }
  expect(await read(jobId)).toMatchObject(waiting)
  await stall()
  valueOf(await worker.retry(jobId, 'resume'))
  await second.failLate()
  expect(await read(jobId)).toMatchObject(waiting)
  expect(send).toHaveBeenCalledTimes(2)
  expect(await worker.runNext(jobId)).toBe(true)
  expect(await worker.runNext(jobId)).toBe(true)
  expect(await worker.runNext(jobId)).toBe(false)
  expect(await read(jobId)).toMatchObject({ state: 'completed' })
  expect(ai.analyze).toHaveBeenCalledOnce()
  expect(ai.embed).toHaveBeenCalledOnce()
})

test('a late failure of the analysis message cannot stop an accepted proposal', async () => {
  const { ai, worker, reviews, confirm, sendLate, read } = hostedQueue()
  const id = await telegramSticker('reanalyzed')
  await confirm(id)
  const [{ id: first }] = await worker.listJobs()
  await worker.runNext(first)
  await worker.runNext(first)
  const [{ id: baseRevisionId }] = await history(id)
  const { jobId, failLate } = await sendLate(() => confirm(id, baseRevisionId))
  expect(await worker.runNext(jobId)).toBe(true)
  expect(await read(jobId)).toMatchObject({ state: 'review' })
  valueOf(
    await reviews.submit({
      stickerId: id,
      reviewId: jobId,
      baseRevisionId,
      action: 'merge',
      fromCandidate: [],
      edits: { description: 'A cat waving' },
    }),
  )
  await failLate()
  expect(await read(jobId)).toMatchObject({ state: 'queued', stage: 'embedding', error: null })
  expect(await worker.runNext(jobId)).toBe(true)
  expect(await history(id)).toMatchObject([
    { active: true, data: { description: 'A cat waving' } },
    { active: false, id: baseRevisionId },
  ])
  expect(ai.analyze).toHaveBeenCalledTimes(2)
  expect(ai.embed).toHaveBeenCalledTimes(2)
})

test('a batch that sends a job late leaves the stage an earlier message has started', async () => {
  const { ai, send, worker, read } = hostedQueue()
  const ids: string[] = []
  for (let n = 0; n < 5; n++) ids.push((await telegramJob('batch-' + n)).id)
  await orm(db).update(jobs).set({ state: 'failed' })
  // Older messages arrive during the first four sends, before the batch sends the fifth job.
  let work: Promise<void> | undefined
  async function analyzeAll() {
    for (const id of ids) await worker.runNext(id)
  }
  send.mockImplementation(async () => {
    work ??= analyzeAll()
    await work
    throw lostResponse
  })
  expect(await worker.retryBatch(ids)).toEqual({ accepted: 0, unconfirmed: 5, skipped: 0 })
  expect(ai.analyze).toHaveBeenCalledTimes(5)
  for (const id of ids)
    expect(await read(id)).toMatchObject({ state: 'queued', stage: 'embedding', error: null })
})

const expireLease = () =>
  orm(db)
    .update(jobs)
    .set({ lease_until: new Date(0) })

// Another set can bring different artwork under a known Telegram file. The import then moves
// the file to the sticker with that artwork.
async function importArtwork(uniqueId: string, digest: string) {
  await createImportRepository(db).transact(async (write) => {
    const id = await write.upsertImportedSticker({ digest, format: 'webp', moving: false })
    await write.saveTelegramFile(id, { uniqueId, fileId: digest })
  })
}

// The worker disappears with a paid attempt open and an import takes the sticker's only file.
async function lostWorker() {
  const hosted = hostedQueue()
  const { id } = await telegramJob('original')
  const cost = { model: 'mock', reserved: analysisEstimate }
  const lease = await hosted.repository.claim({ analysis: cost, embedding: cost }, id)
  await importArtwork('original', 'replacement')
  return { ...hosted, id, attemptId: lease!.attempt_id }
}

test('a redelivery holds an expired attempt after its sticker lost the Telegram file', async () => {
  const { ai, consume, read, id, attemptId } = await lostWorker()
  // While the lease lasts, the queue must keep the message to come back and hold the attempt.
  await expect(consume(id)).rejects.toThrow(RetryDelivery)
  expect(await read(id)).toMatchObject({ state: 'running', redeliverable: false })
  expect((await ledger.usage()).held).toEqual([])
  await expireLease()
  await consume(id)
  expect(await read(id)).toMatchObject({
    state: 'held',
    attempt_id: attemptId,
    error: 'Lease expired. Verify billing before retrying.',
  })
  expect((await ledger.usage()).held).toMatchObject([
    { id: attemptId, job_id: id, reserved: analysisEstimate },
  ])
  await consume(id)
  expect(ai.analyze).not.toHaveBeenCalled()
  expect(ai.embed).not.toHaveBeenCalled()
})

test('an admin can hold an expired attempt after its sticker lost the Telegram file', async () => {
  const { ai, send, worker, read, id, attemptId } = await lostWorker()
  expect(await worker.retry(id, 'check')).toEqual(failure('conflict'))
  expect(await read(id)).toMatchObject({ state: 'running', redeliverable: false })
  await expireLease()
  expect(await read(id)).toMatchObject({ state: 'running', redeliverable: true })
  expect(valueOf(await worker.retry(id, 'check'))).toMatchObject({
    state: 'held',
    attempt_id: attemptId,
  })
  expect(await read(id)).toMatchObject({ state: 'held', redeliverable: false })
  expect((await ledger.usage()).held).toMatchObject([
    { id: attemptId, job_id: id, reserved: analysisEstimate },
  ])
  expect(await worker.retry(id, 'retry')).toEqual(failure('conflict'))
  expect(send).not.toHaveBeenCalled()
  expect(ai.analyze).not.toHaveBeenCalled()
})

test('reconciling the held attempt frees its budget but a retry waits for a Telegram file', async () => {
  const { ai, send, worker, read, id, attemptId } = await lostWorker()
  await ledger.configure({ budget: analysisEstimate })
  await expireLease()
  await worker.runNext(id)
  const other = await telegramJob('other')
  expect(await worker.runNext(other.id)).toBe(false)
  expect(await read(other.id)).toMatchObject({ error: 'Monthly AI budget exhausted.' })

  valueOf(await ledger.reconcile(attemptId, 0))
  expect(await read(id)).toMatchObject({
    state: 'failed',
    error: 'Charge reconciled. Retry manually.',
  })
  expect(await worker.retry(id, 'retry')).toEqual(failure('conflict'))
  expect(await worker.retryBatch([id])).toEqual({ accepted: 0, unconfirmed: 0, skipped: 1 })
  expect(send).not.toHaveBeenCalled()
  valueOf(await worker.retry(other.id, 'retry'))
  expect(await worker.runNext(other.id)).toBe(true)
  expect(ai.analyze).toHaveBeenCalledOnce()

  await importArtwork('returned', 'original')
  expect(valueOf(await worker.retry(id, 'retry'))).toMatchObject({ state: 'queued' })
  expect(send).toHaveBeenLastCalledWith(id)
})

test('a queued job whose sticker lost the Telegram file is never claimed or sent again', async () => {
  const { ai, send, repository, worker, consume, read } = hostedQueue()
  const { id } = await telegramJob('original')
  await importArtwork('original', 'replacement')
  await consume(id)
  expect(await repository.deliveryState(id)).toEqual({ state: 'done' })
  await orm(db)
    .update(jobs)
    .set({ available_at: new Date(0) })
  expect(await worker.runNext(id)).toBe(false)
  expect(await worker.retry(id, 'resume')).toEqual(failure('conflict'))
  expect(await read(id)).toMatchObject({ state: 'queued', attempts: 0, redeliverable: false })
  expect(send).not.toHaveBeenCalled()
  expect(ai.analyze).not.toHaveBeenCalled()
  expect((await ledger.usage()).monthly).toEqual([])
})

const past = new Date(0)
const nextHour = new Date(Date.now() + 3_600_000)

// Another admin can change a job while its old button is still on screen.
test.each([
  ['a failed job', { state: 'failed' }, 'retry'],
  ['a paused job', { state: 'paused' }, 'retry'],
  ['a stalled delivery', { state: 'queued', available_at: past }, 'resume'],
  ['a lost attempt', { state: 'running', lease_until: past }, 'check'],
  ['a job waiting for its worker', { state: 'queued' }, null],
  ['a job being analyzed', { state: 'running', lease_until: nextHour }, null],
  ['a held job', { state: 'held' }, null],
  ['a completed job', { state: 'completed' }, null],
  ['a delivery to a local worker', { hosted: false, state: 'queued', available_at: past }, null],
  ['a local attempt', { hosted: false, state: 'running', lease_until: past }, null],
] as const)('%s refuses every action it does not offer', async (_, fields, offered) => {
  const { send, worker } = hostedQueue()
  const { id, sticker_id } = await telegramJob('target')
  await orm(db).update(jobs).set(fields).where(eq(jobs.id, id))
  const before = await savedJob(id)
  for (const action of ['retry', 'resume', 'check'] as const) {
    if (action === offered) continue
    expect(await worker.retry(id, action), action).toEqual(failure('conflict'))
  }
  for (const action of ['resume', 'check'] as const)
    expect(await queue.retry(id, action), 'local ' + action).toEqual(failure('conflict'))
  expect(await savedJob(id)).toEqual(before)
  const { items } = await createAuditRepository(db).list({ targetId: sticker_id, limit: 1 })
  expect(items).toEqual([])
  expect(send).not.toHaveBeenCalled()

  if (!offered) return
  const { state } = valueOf(await worker.retry(id, offered))
  expect([state, send.mock.calls.length]).toEqual(offered === 'check' ? ['held', 0] : ['queued', 1])
})
