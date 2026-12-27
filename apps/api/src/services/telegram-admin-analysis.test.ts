import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import type { Pool } from 'pg'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import type { AdminGrant, AdminMenu, AnalysisAction } from '../contracts/telegram-admin.js'
import { orm } from '../platform/db.js'
import {
  administrators,
  jobs,
  revisions,
  setStickers,
  stickerSets,
  stickers,
  telegramStickerFiles,
} from '../platform/schema.js'
import { auditActor, RevokedGrant } from '../platform/audit-actor.js'
import { createContextRepository } from '../repositories/context-store.js'
import { createJobRepository } from '../repositories/job-store.js'
import { createLibraryRepository } from '../repositories/library-store.js'
import { createReviewRepository } from '../repositories/review-store.js'
import { dockerFixture } from '../testing/docker-fixture.js'
import { testDatabase } from '../testing/test-db.js'
import { createDelivery } from './hosted-analysis.js'
import { createJobService } from './jobs.js'
import { createAdminAnalysis, isAnalysisAction } from './telegram-admin-analysis.js'

const current = {
  text: 'Hello',
  description: 'A cat',
  characters: ['Cat'],
  actions: ['wave'],
  emotions: [],
  intent: [],
  tags: [],
  motion: null,
}
const proposed = { ...current, text: 'Welcome' }
const embedding = Array(256).fill(0.01)

let db: Pool
let dispose: () => Promise<void>
let store: ReturnType<typeof orm>
let setId: string
let grant: AdminGrant
const send = vi.fn<(id: string) => Promise<void>>().mockResolvedValue(undefined)
let run: ReturnType<typeof createAdminAnalysis>

beforeAll(async () => {
  if (process.env.DOCKER_TEST === '1') {
    const fixture = await dockerFixture()
    db = fixture.db
    dispose = fixture.dispose
  } else {
    db = await testDatabase()
    dispose = () => db.end()
  }
  store = orm(db)
  const [admin] = await store.insert(administrators).values({ telegram_user_id: 72n }).returning()
  grant = { userId: '72', grantId: admin.grant_id }
  const deliver = createDelivery(createJobRepository(db, { hosted: true }), send)
  run = createAdminAnalysis(db, { hosted: true, deliver })
}, 20000)

afterAll(async () => dispose?.())

beforeEach(async () => {
  send.mockClear()
  await db.query('TRUNCATE stickers, sticker_sets CASCADE')
  const [set] = await store.insert(stickerSets).values({ name: 'Cats' }).returning()
  setId = set.id
})

async function sticker(digest: string, format = 'webp') {
  const [item] = await store.insert(stickers).values({ digest, format, moving: false }).returning()
  await store.insert(setStickers).values({ sticker_id: item.id, set_id: setId })
  await store
    .insert(telegramStickerFiles)
    .values({ sticker_id: item.id, file_unique_id: digest, file_id: 'file-' + digest })
  return item.id
}

async function publish(id: string) {
  const [base] = await store
    .insert(revisions)
    .values({
      sticker_id: id,
      model: 'mock',
      prompt_version: 'mock',
      data: current,
      embedding,
      embedding_model: 'mock',
    })
    .returning()
  await store.update(stickers).set({ active_revision: base.id }).where(eq(stickers.id, id))
  return base.id
}

async function proposal(digest: string, data = proposed) {
  const stickerId = await sticker(digest)
  const baseRevisionId = await publish(stickerId)
  await createReviewRepository(db, { hosted: true }).save(
    { stickerId, baseRevisionId, edits: { text: data.text } },
    data,
  )
  return stickerId
}

function button(menu: AdminMenu, text: string) {
  const action = menu.rows.flat().find((row) => row.text === text)?.action
  if (!action || !isAnalysisAction(action)) throw new Error('Missing button ' + text)
  return action
}

it('confirms only eligible previewed stickers and refuses stale collection actions', async () => {
  const first = await sticker('first')
  const second = await sticker('second')
  await sticker('unsupported', 'png')
  await publish(await sticker('published'))
  const request = { kind: 'analyze', type: 'set', id: setId, reanalyze: false } as const
  const preview = await run(request, grant)
  expect(preview.text).toContain('2 eligible stickers')
  expect(preview.text).toContain('paid OpenAI')
  expect(JSON.stringify(preview)).not.toMatch(/usage|cost|key|estimated|remaining|\$/i)
  const confirm = button(preview, 'Confirm analysis')
  for (const action of [request, confirm]) {
    const stale = { ...action, type: 'collection' } as unknown as AnalysisAction
    expect((await run(stale, grant)).text).toContain('Choose a sticker or a set')
  }
  await expect(run(confirm, { ...grant, grantId: randomUUID() })).rejects.toThrow(RevokedGrant)
  expect(await store.select().from(jobs)).toEqual([])
  // A dashboard session can be revoked after authentication but before its write.
  const revoked = {
    source: 'dashboard',
    role: 'admin',
    displayName: null,
    userId: grant.userId,
    grantId: randomUUID(),
  } as const
  await expect(auditActor.run(revoked, () => run(confirm))).rejects.toThrow(RevokedGrant)
  expect(await store.select().from(jobs)).toEqual([])
  const single = await run({ ...request, type: 'sticker', id: first }, grant)
  expect(send).not.toHaveBeenCalled()
  await run(button(single, 'Confirm analysis'), grant)
  await sticker('added later')
  expect((await run(confirm, grant)).text).toContain('Skipped 1')
  expect((await run(confirm, grant)).text).toContain('Nothing was queued')
  const rows = await store.select().from(jobs)
  expect(rows.map((j) => j.sticker_id).sort()).toEqual([first, second].sort())
  expect(send).toHaveBeenCalledTimes(2)
  for (const job of rows) expect(send).toHaveBeenCalledWith(job.id)
})

it('keeps the published version through reanalysis and embedding, then preserves history', async () => {
  const id = await sticker('cat')
  const base = await publish(id)
  const history = () => createLibraryRepository(db).history(id)
  const worker = createJobService(
    createJobRepository(db, { hosted: true }),
    createContextRepository(db),
    {
      analyze: async () => ({ value: proposed, inputTokens: 20, outputTokens: 10 }),
      embed: async () => ({ value: embedding, inputTokens: 5 }),
    },
    async () => [Buffer.from('image')],
  )
  const preview = await run({ kind: 'analyze', type: 'sticker', id, reanalyze: true })
  expect(preview.text).toContain('Reanalyze 1 eligible sticker')
  const confirm = button(preview, 'Confirm reanalysis')
  await run(confirm)
  const [[jobId]] = send.mock.calls
  await worker.runNext(jobId)
  const review = await run({ kind: 'reviews', stickerId: id }, grant)
  expect(review.stickerFileId).toBe('file-cat')
  expect(review.text).toMatch(/Active version.*Hello.*Proposed version.*Welcome/s)
  const accept = await run(button(review, 'Accept proposal'), grant)
  expect(accept.text).toContain('paid OpenAI embedding')
  expect(send).toHaveBeenCalledOnce()
  const decision = button(accept, 'Confirm accept')
  await expect(run(decision, { ...grant, grantId: randomUUID() })).rejects.toThrow(RevokedGrant)
  await run(decision, grant)
  expect(send.mock.calls).toEqual([[jobId], [jobId]])
  expect(await history()).toMatchObject([{ id: base, active: true, data: current }])
  await worker.runNext(jobId)
  expect(await history()).toMatchObject([
    { active: true, data: proposed },
    { id: base, active: false, data: current },
  ])
  expect((await run(confirm)).text).toContain('Nothing was queued')
})

it('limits bulk decisions to the snapshot and skips resolved and stale proposals', async () => {
  const outside = await proposal('other')
  await store.delete(setStickers).where(eq(setStickers.sticker_id, outside))
  const a = await proposal('a')
  const b = await proposal('b')
  const c = await proposal('c')
  const reviews = createReviewRepository(db)
  const menu = await run({ kind: 'reviews', setId })
  expect(menu.text).toContain('3 remaining')
  expect((await run(button(menu, 'Next sticker'))).stickerFileId).toBe('file-b')
  const bulk = await run(button(menu, 'Accept all remaining'))
  const keep = button(menu, 'Keep current')
  const afterKeep = await run(keep)
  expect(afterKeep.text).toContain('2 remaining')
  expect((await run(keep)).text).toContain('Skipped 1')
  await publish(c)
  const late = await proposal('late')
  const summary = await run(button(bulk, 'Confirm accept'))
  expect(summary.text).toContain('Skipped 2')
  expect(await reviews.list(a)).toMatchObject([{ decision: 'keep' }])
  expect(await reviews.list(b)).toMatchObject([{ decision: 'accept' }])
  for (const id of [c, late, outside])
    expect(await reviews.list(id)).toMatchObject([{ decision: null }])
  expect(send).toHaveBeenCalledOnce()
})

it('continues delivering accepted jobs after a broker failure and keeps earlier choices', async () => {
  await proposal('a')
  await proposal('b')
  const menu = await run({ kind: 'reviews' })
  const keep = await run(button(menu, 'Keep all remaining'))
  const accept = await run(button(menu, 'Accept all remaining'))
  send.mockRejectedValueOnce(new Error('secret credential'))
  const result = await run(button(accept, 'Confirm accept'))
  expect(result.text).toContain('could not be delivered')
  expect(result.text).not.toContain('secret')
  expect(send).toHaveBeenCalledTimes(2)
  await proposal('c')
  await proposal('d')
  await run(button(keep, 'Confirm keep'))
  const pending = await run({ kind: 'reviews' })
  expect(pending.text).toContain('2 remaining')
  const batch = await run(button(pending, 'Keep all remaining'))
  await run(button(batch, 'Confirm keep'))
  const rows = await store.select().from(jobs)
  expect(rows.map((j) => [j.decision, j.state]).sort()).toEqual([
    ['accept', 'failed'],
    ['accept', 'queued'],
    ['keep', 'completed'],
    ['keep', 'completed'],
  ])
  expect(send).toHaveBeenCalledTimes(2)
})

it('paginates long Unicode versions without losing the selected sticker', async () => {
  await proposal('cat', { ...proposed, text: '🐈'.repeat(1800) + ' Done' })
  await proposal('dog')
  const first = await run({ kind: 'reviews', setId })
  expect(first.text).toContain('Active version')
  const second = await run(button(first, 'Details 2/3'))
  const third = await run(button(second, 'Details 3/3'))
  for (const page of [second, third]) {
    expect(page.text).toContain('Proposed version')
    expect(page.text.length).toBeLessThanOrEqual(4096)
    expect(page.text).not.toMatch(/[\uD800-\uDFFF]/u)
  }
  expect(third.text).toContain(' Done')
  expect((await run(button(third, 'Keep current'))).stickerFileId).toBe('file-dog')
  expect(send).not.toHaveBeenCalled()
})

it('leaves proposals open when a validation error prevents publication', async () => {
  const id = await proposal('length', { ...proposed, text: '🐈'.repeat(2050) })
  const review = await run({ kind: 'reviews' })
  const confirm = await run(button(review, 'Accept proposal'))
  const result = await run(button(confirm, 'Confirm accept'))
  expect(result.text).toContain('too long to publish')
  expect(result.text).toContain('1 remaining')
  expect(result.text).toContain(id.slice(0, 8))
  expect((await run(button(result, 'Keep current'))).text).toContain('Kept 1')
  expect(send).not.toHaveBeenCalled()
})

it('identifies the selected sticker even if it has no preview', async () => {
  const id = await proposal('local')
  await store.delete(telegramStickerFiles)
  const local = createAdminAnalysis(db, { hosted: false, deliver: vi.fn() })
  const page = await local({ kind: 'reviews' })
  expect(page.stickerFileId).toBeUndefined()
  expect(page.text).toContain('No preview')
  expect(page.text).toContain(id.slice(0, 8))
  const confirmation = await local(button(page, 'Accept proposal'))
  expect(confirmation.text).toContain(id.slice(0, 8))
})

it('delivers every committed set request after a failed send and never requeues a replay', async () => {
  for (let i = 0; i < 6; i++) await sticker('cat-' + i)
  const menu = await run({ kind: 'analyze', type: 'set', id: setId, reanalyze: false })
  const confirm = button(menu, 'Confirm analysis')
  send.mockRejectedValueOnce(new Error('broker unavailable'))
  expect((await run(confirm)).text).toContain('could not be delivered')
  expect((await run(confirm)).text).toContain('Nothing was queued')
  const rows = await store.select().from(jobs)
  expect(rows.filter((job) => job.state === 'failed')).toHaveLength(1)
  expect(send).toHaveBeenCalledTimes(6)
  for (const job of rows) expect(send).toHaveBeenCalledWith(job.id)
})
