import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { eq, getTableColumns, getTableName } from 'drizzle-orm'
import type { Pool } from 'pg'
import sharp from 'sharp'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { acceptCandidate } from '../testing/accept-candidate.js'
import { createRuntime } from '../bootstrap.js'
import { orm } from '../platform/db.js'
import { createAssets } from '../catalog/assets.js'
import { testDatabase } from '../testing/test-db.js'
import { dockerFixture } from '../testing/docker-fixture.js'
import { seedLegacyCatalog } from '../testing/legacy-catalog.js'
import * as tables from '../platform/schema.js'
import type { Provider } from '../contracts/inference.js'

const fake: Provider = {
  analyze: vi.fn(async () => ({
    value: {
      description: 'hello from a cat',
      text: 'Hello',
      characters: ['cat'],
      actions: ['waving'],
      emotions: [],
      intent: ['greeting'],
      tags: ['hello'],
      motion: null,
    },
    inputTokens: 100,
    outputTokens: 50,
  })),
  embed: vi.fn(async () => ({ value: Array(256).fill(1), inputTokens: 10, outputTokens: 0 })),
  decide: async ({ history }) => {
    const calls = []
    if (!history.length) calls.push({ mode: 'description' as const, query: 'waving' })
    return {
      value: {
        calls,
        ids: history.flatMap((h) => h.results.map((r) => r.id)),
        clarification: null,
      },
      inputTokens: 10,
      outputTokens: 5,
    }
  },
}
let db: Pool,
  dir: string,
  assets: ReturnType<typeof createAssets>,
  app: ReturnType<typeof createRuntime>['app'],
  runNext: ReturnType<typeof createRuntime>['runNext']
let dispose: (() => Promise<void>) | undefined
beforeAll(async () => {
  if (process.env.DOCKER_TEST === '1') {
    const fixture = await dockerFixture()
    db = fixture.db
    dispose = fixture.dispose
  } else {
    db = await testDatabase()
    dispose = () => db.end()
  }
  dir = await mkdtemp(join(tmpdir(), 'stickoji-http-'))
  assets = createAssets(dir)
  const runtime = createRuntime(db, assets, fake)
  app = runtime.app
  runNext = runtime.runNext
}, 20000)
afterAll(async () => {
  await dispose?.()
  if (dir) await rm(dir, { recursive: true, force: true })
})
async function request(path: string, data?: unknown, status = 200) {
  let request: RequestInit = {}
  if (data !== undefined) {
    request = {
      method: 'POST',
      body: JSON.stringify(data),
      headers: { 'Content-Type': 'application/json' },
    }
  }
  const result = await app.request(path, request)
  const body = await result.json()
  expect(result.status, JSON.stringify(body)).toBe(status)
  return body
}
async function seed(color: string, options?: { name?: string; analyze?: boolean }) {
  const bytes = await sharp({ create: { width: 10, height: 10, channels: 3, background: color } })
    .png()
    .toBuffer()
  return seedLegacyCatalog(db, assets, [bytes], options)
}

it.runIf(process.env.DOCKER_TEST === '1')(
  'keeps Drizzle mappings aligned with migrated PostgreSQL columns',
  async () => {
    const { rows } = await db.query(`
    SELECT c.relname || '.' || a.attname AS key, format_type(a.atttypid, a.atttypmod) AS type,
           a.attnotnull AS required, a.atthasdef AS defaulted
    FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
    WHERE c.relnamespace = current_schema()::regnamespace AND c.relkind = 'r'
      AND a.attnum > 0 AND NOT a.attisdropped`)
    const mapped = Object.values(tables).flatMap((table) =>
      Object.values(getTableColumns(table)).map((column) => ({
        key: getTableName(table) + '.' + column.name,
        type: column.getSQLType(),
        required: column.notNull,
        defaulted: column.hasDefault,
      })),
    )
    expect(rows).toHaveLength(mapped.length)
    expect(rows).toEqual(expect.arrayContaining(mapped))
  },
)

it('rejects malformed cursors and resumes an empty list without another reset', async () => {
  for (const path of ['/jobs/sync', '/stickers/sync']) {
    for (const cursor of [0, '', '-1', '1.5', '9'.repeat(19)]) await request(path, { cursor }, 400)
    const empty = await request(path, {})
    expect(empty).toEqual({ cursor: expect.stringMatching(/^\d+$/), reset: true, items: [] })
    expect(await request(path, { cursor: empty.cursor })).toMatchObject({ reset: false, items: [] })
  }
})

it('serves the local Swagger UI and accepts imports only by Telegram link', async () => {
  for (const path of ['/docs', '/swagger-ui.css', '/swagger-ui-bundle.js']) {
    const response = await app.request(path)
    expect(response.status, path).toBe(200)
    expect((await response.text()).length).toBeGreaterThan(100)
  }
  const spec = await request('/openapi.json')
  expect(
    Object.values(spec.paths).flatMap((methods) => Object.keys(methods as object)),
  ).toHaveLength(63)
  expect(spec.paths['/jobs/sync'].post).toBeDefined()
  expect(spec.paths['/jobs/retry-batch'].post.responses[200]).toBeDefined()
  expect(spec.paths['/stickers/sync'].post).toBeDefined()
  expect(Object.keys(spec.paths['/scope']).sort()).toEqual(['get', 'post'])
  expect(spec.paths['/openai-keys'].get).toBeDefined()
  await request('/openai-keys', undefined, 403)
  for (const action of ['add', 'update', 'test', 'delete']) {
    expect(spec.paths['/openai-keys/' + action].post).toBeDefined()
    await request('/openai-keys/' + action, {}, 403)
  }
  expect(Object.keys(spec.paths['/audit'])).toEqual(['get'])
  await request('/audit', undefined, 403)
  expect(spec.paths['/admins/invitations'].get).toBeDefined()
  expect(spec.paths['/admins/invitations/create'].post).toBeDefined()
  expect(spec.paths['/admins/invitations/revoke'].post).toBeDefined()
  expect(spec.paths['/auth/session'].get).toBeDefined()
  expect(spec.paths['/admins/revoke'].post).toBeDefined()
  expect(spec.paths['/admins/grant']).toBeUndefined()
  await request('/admins/invitations', undefined, 403)
  await request('/admins/invitations/create', {}, 403)
  await request('/admins/invitations/revoke', {}, 403)
  expect(spec.paths['/jobs/events'].get.responses[200].content['text/event-stream']).toBeDefined()
  expect(spec.paths['/imports/telegram/preview'].post).toBeDefined()
  expect(spec.paths['/imports/telegram/confirm'].post).toBeDefined()
  for (const path of ['/imports/preview', '/imports/confirm']) {
    expect(spec.paths[path]).toBeUndefined()
    expect((await app.request(path, { method: 'POST' })).status).toBe(404)
  }
  expect(spec.paths['/search'].post.responses[200]).toBeDefined()
  expect(spec.paths['/analysis/preview'].post.responses[200]).toBeDefined()
  expect(spec.paths['/analysis/confirm'].post.responses[200]).toBeDefined()
  expect(await request('/health')).toEqual({ ok: true })
  expect((await app.request('http://untrusted.example/health')).status).toBe(403)
  expect(
    (await app.request('/health', { headers: { Origin: 'https://untrusted.example' } })).status,
  ).toBe(403)
  await request('/collections', { name: ' ' }, 400)
  await request('/settings', { toolLimit: 0 }, 400)
  await request('/settings', { dailySearchLimit: -1 }, 400)
  expect((await request('/settings', { dailySearchLimit: 0 })).dailySearchLimit).toBe(0)
  expect((await request('/settings', { toolLimit: 5 })).dailySearchLimit).toBe(0)
  await request('/settings', { dailySearchLimit: 5 })
})

it('walks through catalog recovery, curation, reanalysis and four-mode comparison', async () => {
  const first = (await request('/collections', { name: 'A' })).id
  const second = (await request('/collections', { name: 'B' })).id
  for (const name of ['A', 'a', 'ａ']) {
    expect(await request('/collections', { name }, 409)).toEqual({
      error: 'Name already exists.',
    })
  }
  expect(
    await request('/collections/set', { collectionId: first, setId: second, follow: true }, 404),
  ).toEqual({ error: 'Referenced record not found.' })
  const saved = await seed('red', { name: 'Cats', analyze: true })
  const [id] = saved.stickerIds
  const [{ digest }] = await request('/stickers')
  expect((await app.request('/assets/' + digest)).headers.get('content-type')).toBe('image/png')
  const png = await app.request('/assets/' + digest + '/preview')
  expect(png.headers.get('content-type')).toBe('image/png')
  expect((await sharp(Buffer.from(await png.arrayBuffer())).metadata()).width).toBe(10)
  await request('/assets/' + '0'.repeat(64) + '/preview', undefined, 404)
  await seed('blue')
  expect(await request('/stickers')).toHaveLength(2)
  expect(await request('/sets')).toMatchObject([{ name: 'Cats', stickers: [id] }])
  expect(await request('/jobs')).toHaveLength(1)
  expect(fake.analyze).not.toHaveBeenCalled()
  const follow = { collectionId: first, setId: saved.setId, follow: true }
  await request('/collections/set', follow)
  await request('/collections/set', { ...follow, collectionId: second })
  const override = { collectionId: first, stickerId: id, mode: 'include' }
  await request('/collections/sticker', override)
  // The first collection includes this sticker directly and through its set.
  expect(await request('/scope')).toEqual([
    { collectionId: first, stickerIds: [id] },
    { collectionId: second, stickerIds: [id] },
  ])
  await request('/collections/set', { ...follow, follow: false })
  const members = async (...collections: string[]) =>
    (await request('/scope', { collections })).stickerIds
  expect(await members(first)).toEqual([id])
  expect(await request('/scope')).toContainEqual({ collectionId: first, stickerIds: [id] })
  await request('/collections/set', follow)
  await request('/collections/sticker', { ...override, mode: 'exclude' })
  expect(await request('/scope')).toEqual([
    { collectionId: first, stickerIds: [] },
    { collectionId: second, stickerIds: [id] },
  ])
  expect(await members(first)).toEqual([])
  expect(await members(first, second)).toEqual([id])
  expect(await request('/collections')).toHaveLength(2)
  await request('/collections/sticker', { ...override, mode: 'inherit' })
  expect(await members(first, second)).toEqual([id])
  await request('/settings', { budget: 0, toolLimit: 3 })
  expect(await runNext()).toBe(false)
  const [paused] = await request('/jobs')
  expect(paused.state).toBe('paused')
  await request('/settings', { budget: 1000000 })
  await request('/jobs/retry', { id: paused.id, action: 'retry' })
  for (let i = 0; i < 2; i++) expect(await runNext()).toBe(true)
  await request('/stickers/tags', { id, tags: ['custom'] })
  await request('/stickers/analyze', { id, reanalyze: true })
  expect(await runNext()).toBe(true)
  expect(await runNext()).toBe(false)
  await acceptCandidate(request, id)
  expect(await runNext()).toBe(true)
  const revisions = await request('/stickers/history', { id })
  expect(revisions).toHaveLength(2)
  expect(revisions.filter((r: { active: boolean }) => r.active)).toHaveLength(1)
  const search = { collections: [first, second], mode: 'compare', query: 'Hello' }
  expect(await request('/search', { ...search, collections: [] })).toEqual({
    selectionRequired: true,
    panels: [],
  })
  expect(fake.embed).toHaveBeenCalledTimes(2)
  const { panels } = await request('/search', search)
  expect(panels).toHaveLength(4)
  for (const panel of panels) expect(panel).toMatchObject({ status: 'ok', results: [{ id }] })
  expect(
    (await request('/search', { ...search, mode: 'description', query: 'custom' })).panels[0]
      .results,
  ).toHaveLength(1)
  expect((await request('/usage')).monthly.length).toBeGreaterThan(0)
  expect((await request('/settings')).toolLimit).toBe(3)
}, 20000)

it('settles an uncertain attempt once and recovers without disclosing provider errors', async () => {
  const {
    stickerIds: [id],
  } = await seed('green', { analyze: true })
  const timeout = {
    ...fake,
    analyze: async () => {
      throw new DOMException('private request text', 'TimeoutError')
    },
  }
  await createRuntime(db, assets, timeout).runNext()
  const job = (await request('/jobs')).find((j: { sticker_id: string }) => j.sticker_id === id)
  expect(job.state).toBe('held')
  expect(job.error).not.toContain('private')
  await request('/jobs/retry', { id: job.id, action: 'retry' }, 409)
  expect(await request('/jobs/retry-batch', { ids: [job.id] })).toEqual({
    accepted: 0,
    unconfirmed: 0,
    skipped: 1,
  })
  const held = (await request('/usage')).held
  expect(held[0].id).toBe(job.attempt_id)
  const charge = { id: held[0].id, cost: 10 }
  await request('/usage/reconcile', charge)
  await request('/usage/reconcile', charge, 409)
  await request('/jobs/retry', { id: job.id, action: 'retry' })
  for (let i = 0; i < 2; i++) expect(await runNext()).toBe(true)
  expect(await request('/stickers/history', { id })).toHaveLength(1)
})

it('retries a confirmed batch once and resumes failed embeddings from the saved analysis', async () => {
  const path = '/jobs/retry-batch'
  for (const ids of [[], ['invalid']]) await request(path, { ids }, 400)

  const enqueue = async (color: string) => {
    const {
      stickerIds: [id],
    } = await seed(color)
    return request('/stickers/analyze', { id })
  }
  const failed = await enqueue('brown')
  await runNext()
  vi.mocked(fake.embed).mockRejectedValueOnce(new Error('Invalid embedding'))
  await runNext()
  const paused = await enqueue('lime')
  await request('/settings', { budget: 0 })
  expect(await runNext()).toBe(false)
  await request('/settings', { budget: 1000000 })

  const input = { ids: [failed.id, paused.id, paused.id, crypto.randomUUID()] }
  expect(await request(path, input)).toEqual({ accepted: 2, unconfirmed: 0, skipped: 1 })
  expect(await request(path, input)).toEqual({ accepted: 0, unconfirmed: 0, skipped: 3 })
  const queued = { state: 'queued', attempts: 0, error: null }
  expect(await request('/jobs')).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: failed.id, ...queued, stage: 'embedding' }),
      expect.objectContaining({ id: paused.id, ...queued, stage: 'analysis' }),
    ]),
  )
  const calls = vi.mocked(fake.analyze).mock.calls.length
  for (let i = 0; i < 3; i++) expect(await runNext()).toBe(true)
  expect(fake.analyze).toHaveBeenCalledTimes(calls + 1)
  for (const { sticker_id: id } of [failed, paused]) {
    expect(await request('/stickers/history', { id })).toHaveLength(1)
  }
})

it('rechecks the shared revision before reanalysis and keeps both successful versions', async () => {
  const { setId, stickerIds } = await seed('purple', { name: 'Unassigned' })
  const [id] = stickerIds
  await request('/stickers/analyze', { id })
  for (let i = 0; i < 2; i++) expect(await runNext()).toBe(true)
  const scope = { type: 'set', id: setId }
  expect((await request('/analysis/preview', scope)).stickerIds).toEqual([])
  const repeat = { ...scope, reanalyze: true }
  const preview = await request('/analysis/preview', repeat)
  expect(preview.stickerIds).toEqual([id])
  expect(preview.revisionIds[id]).toBeTruthy()
  await request('/analysis/confirm', { ...repeat, stickerIds }, 400)
  const confirmed = { ...repeat, stickerIds, revisionIds: preview.revisionIds }
  expect((await request('/analysis/confirm', confirmed)).queued).toBe(1)
  expect((await request('/analysis/confirm', confirmed)).queued).toBe(0)
  expect(await runNext()).toBe(true)
  expect(await runNext()).toBe(false)
  await acceptCandidate(request, id)
  expect(await runNext()).toBe(true)
  expect((await request('/analysis/confirm', confirmed)).queued).toBe(0)
  expect(await request('/stickers/history', { id })).toHaveLength(2)
})

it('edits and clears context without incurring charges or queuing analysis', async () => {
  const collection = await request('/collections', { name: 'Rail' })
  const { setId } = await seed('yellow', { name: 'Conductors' })
  const jobs = await request('/jobs')
  const usage = await request('/usage')
  const getSet = async () =>
    (await request('/sets')).find((set: { id: string }) => set.id === setId)
  const getCollection = async () =>
    (await request('/collections')).find((item: { id: string }) => item.id === collection.id)
  expect(await getCollection()).toMatchObject({ context: '' })
  expect(await getSet()).toMatchObject({ context: '', contextSource: 'pending' })

  await request('/collections/context', { id: setId, context: 'Unknown' }, 404)
  await request('/sets/context', { id: collection.id, context: 'Unknown' }, 404)
  await request('/sets/context', { id: setId, context: 'x'.repeat(501) }, 400)
  await request('/collections/context', { id: collection.id }, 400)
  await request('/sets/context', { id: setId, context: 'AI', contextSource: 'auto' }, 400)
  await request('/collections/context', { id: collection.id, context: '  Railway mascots  ' })
  expect(await getCollection()).toMatchObject({ context: 'Railway mascots' })
  await db.query("UPDATE sticker_sets SET context='Bird', context_source='auto' WHERE id=$1", [
    setId,
  ])
  expect(await getSet()).toMatchObject({ context: 'Bird', contextSource: 'auto' })
  await request('/sets/context', { id: setId, context: '  Penguin  ' })
  expect(await getSet()).toMatchObject({ context: 'Penguin', contextSource: 'manual' })
  await request('/sets/context', { id: setId, context: '   ' })
  expect(await getSet()).toMatchObject({ context: '', contextSource: 'pending' })
  await request('/collections/context', { id: collection.id, context: '' })
  expect(await getCollection()).toMatchObject({ context: '' })
  expect(await request('/jobs')).toEqual(jobs)
  expect(await request('/usage')).toEqual(usage)
})

it('keeps a rejected proposal without paying for an embedding or changing search', async () => {
  const {
    stickerIds: [id],
  } = await seed('orange', { analyze: true })
  await runNext()
  await runNext()
  const [base] = await request('/stickers/history', { id })
  const job = await request('/stickers/analyze', { id, reanalyze: true })
  await runNext()
  const target = { stickerId: id, reviewId: job.id, baseRevisionId: base.id }
  const decision = { ...target, action: 'keep' }
  const usage = await request('/usage')
  await request('/jobs/retry', { id: job.id, action: 'retry' }, 409)
  await request('/stickers/analyze', { id, reanalyze: true }, 409)
  await request('/stickers/reviews/decide', { ...decision, baseRevisionId: job.id }, 409)
  await request('/stickers/reviews/decide', { ...decision, stickerId: job.id }, 409)
  expect(await request('/stickers/reviews/decide', decision)).toMatchObject({ state: 'completed' })
  await request('/stickers/reviews/decide', { ...target, action: 'accept' }, 409)
  expect(await runNext()).toBe(false)
  expect(await request('/usage')).toEqual(usage)
  expect(await request('/stickers/history', { id })).toEqual([base])
  expect(await request('/stickers/reviews', { id })).toMatchObject([
    { ...target, candidate: base.data, decision: 'keep', resultRevisionId: base.id },
  ])
})

it('publishes approved keywords in four languages without replacing OCR or buying another vector', async () => {
  const {
    setId,
    stickerIds: [id],
  } = await seed('indigo', { name: 'Keywords', analyze: true })
  const { id: collectionId } = await request('/collections', { name: 'Multilingual' })
  await request('/collections/set', { collectionId, setId, follow: true })
  await runNext()
  await runNext()
  const [base] = await request('/stickers/history', { id })
  const target = { stickerId: id, baseRevisionId: base.id }
  const keywords = { en: ['salute'], 'zh-TW': ['揮手'], 'zh-CN': ['挥手'], ja: ['手を振る'] }
  await request('/characters/review', { stickerId: id, revisionId: base.id })
  const usage = await request('/usage')
  const find = async (query: string, mode = 'description') => {
    const {
      panels: [panel],
    } = await request('/search', { collections: [collectionId], query, mode })
    expect(panel.providerCalls).toBe(0)
    return panel.results.map((row: { id: string }) => row.id)
  }
  for (const invalid of [
    { en: ['salute'] },
    { ...keywords, ja: [' '] },
    { ...keywords, en: ['x'.repeat(65)] },
  ]) {
    await request('/stickers/reviews/edit', { ...target, edits: { keywords: invalid } }, 400)
  }
  const { id: reviewId } = await request('/stickers/reviews/edit', {
    ...target,
    edits: { keywords, description: 'Unselected change' },
  })
  expect(await find('揮手')).toEqual([])
  expect(await request('/stickers/reviews', { id })).toMatchObject([{ candidate: { keywords } }])
  const decision = { ...target, reviewId, action: 'merge', fromCandidate: ['keywords'] }
  await request('/stickers/reviews/decide', { ...decision, reviewId: id }, 409)
  expect(await request('/stickers/reviews/decide', decision)).toMatchObject({ state: 'completed' })
  await request('/stickers/reviews/decide', decision, 409)
  expect(await runNext()).toBe(false)
  for (const query of ['ＳＡＬＵＴＥ', '揮手', '挥手', '手を振る'])
    expect(await find(query)).toEqual([id])
  expect(await find('揮手', 'text')).toEqual([])
  expect(await find('Hello', 'text')).toEqual([id])
  const history = await request('/stickers/history', { id })
  expect(history).toMatchObject([
    { active: true, data: { ...base.data, keywords } },
    { ...base, active: false },
  ])
  const reviews = await orm(db)
    .select()
    .from(tables.characterReviews)
    .where(eq(tables.characterReviews.revisionId, history[0].id))
  expect(reviews).toHaveLength(1)
  const repeat = { stickerId: id, baseRevisionId: history[0].id }
  const proposal = await request('/stickers/reviews/edit', { ...repeat, edits: { keywords } })
  const accepted = await request('/stickers/reviews/decide', {
    ...repeat,
    reviewId: proposal.id,
    action: 'accept',
  })
  expect(accepted.state).toBe('completed')
  expect(await runNext()).toBe(false)
  expect(await request('/usage')).toEqual(usage)
})

it('merges fields and edits, publishing the final data only after embedding succeeds', async () => {
  const {
    setId,
    stickerIds: [id],
  } = await seed('pink', { name: 'Merge', analyze: true })
  const { id: collectionId } = await request('/collections', { name: 'Review' })
  await request('/collections/set', { collectionId, setId, follow: true })
  const find = async (query: string) => {
    const { panels } = await request('/search', {
      mode: 'text',
      collections: [collectionId],
      query,
    })
    return panels[0].results
  }
  await runNext()
  await runNext()
  const [base] = await request('/stickers/history', { id })
  const target = { stickerId: id, baseRevisionId: base.id }
  const edit = '/stickers/reviews/edit'
  const decide = '/stickers/reviews/decide'
  for (const edits of [
    {},
    { motion: 'Waving' },
    { description: ' ' },
    { text: 'a'.repeat(8001) },
    { characterIds: [] },
    { manual_tags: [] },
  ]) {
    await request(edit, { ...target, edits }, 400)
  }
  const edits = {
    text: 'Goodbye',
    description: 'Running',
    actions: ['running'],
    characters: [{ name: 'Guest', characterId: null, variantId: null }],
  }
  const usage = await request('/usage')
  const job = await request(edit, { ...target, edits })
  expect(job.state).toBe('review')
  await request(edit, { ...target, edits }, 409)
  expect(await runNext()).toBe(false)
  expect(await request('/usage')).toEqual(usage)
  expect(await find('Goodbye')).toEqual([])
  expect(await find('Hello')).toMatchObject([{ id }])
  const decision = {
    ...target,
    reviewId: job.id,
    action: 'merge',
    fromCandidate: ['text', 'characters', 'description'],
    edits: { description: 'A waving guest', tags: [] },
  }
  await request(decide, { ...decision, fromCandidate: ['characterIds'] }, 400)
  await request(decide, { ...decision, action: 'accept' }, 400)
  expect(await request(decide, decision)).toMatchObject({ state: 'queued', stage: 'embedding' })
  await request(decide, decision, 409)
  expect(await find('Goodbye')).toEqual([])
  expect(await runNext()).toBe(true)
  expect(await find('Hello')).toEqual([])
  expect(await find('Goodbye')).toMatchObject([{ id }])
  const expected = { ...base.data, text: 'Goodbye', ...decision.edits, characters: ['Guest'] }
  expect(fake.embed).toHaveBeenLastCalledWith(JSON.stringify(expected))
  const [published, old] = await request('/stickers/history', { id })
  expect(old).toEqual({ ...base, active: false })
  expect(published).toMatchObject({
    active: true,
    data: { ...expected, characterIds: [null], variantIds: [null] },
  })
  expect(await request('/stickers/reviews', { id })).toMatchObject([
    { decision: 'merge', candidate: { description: 'Running' }, resultRevisionId: published.id },
  ])
  await request(edit, { ...target, edits }, 409)
})

it.runIf(process.env.DOCKER_TEST === '1')(
  'commits only one of two concurrent decisions',
  async () => {
    const {
      stickerIds: [id],
    } = await seed('teal', { analyze: true })
    await runNext()
    await runNext()
    const [base] = await request('/stickers/history', { id })
    const target = { stickerId: id, baseRevisionId: base.id }
    const job = await request('/stickers/reviews/edit', { ...target, edits: { text: 'Updated' } })
    const responses = await Promise.all(
      ['accept', 'keep'].map((action) =>
        app.request('/stickers/reviews/decide', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...target, reviewId: job.id, action }),
        }),
      ),
    )
    expect(responses.map((r) => r.status).sort()).toEqual([200, 409])
    const accepted = responses[0].status === 200
    expect(await runNext()).toBe(accepted)
    const [result] = await request('/stickers/history', { id })
    expect(result.id !== base.id).toBe(accepted)
    expect(await request('/stickers/reviews', { id })).toMatchObject([
      { resultRevisionId: result.id },
    ])
  },
)
