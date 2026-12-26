import { createHash, randomBytes } from 'node:crypto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { orm } from '../platform/db.js'
import { openAIRequest } from '../platform/openai/client.js'
import { provider } from '../platform/provider.js'
import { jobs, stickers, telegramStickerFiles, usageEvents } from '../platform/schema.js'
import { createJobRepository } from '../repositories/job-store.js'
import { createOpenAIKeyRepository } from '../repositories/openai-key-store.js'
import { createUsageRepository } from '../repositories/usage-store.js'
import { dockerFixture } from '../testing/docker-fixture.js'
import { simulatedTelegram } from '../testing/simulated-telegram.js'
import { testDatabase } from '../testing/test-db.js'
import { createHostedAnalysisWorker } from '../vercel-analysis.js'
import { createOpenAIAccounts, hostedOpenAIConfig } from './openai-dispatch.js'
import { BudgetExhausted, createUsageService } from './usage.js'

async function setup() {
  if (process.env.DOCKER_TEST === '1') return dockerFixture('dispatch_')
  const db = await testDatabase()
  return { db, dispose: () => db.end() }
}

let fixture: Awaited<ReturnType<typeof setup>>
beforeEach(async () => {
  fixture = await setup()
}, 15000)
afterEach(async () => {
  vi.unstubAllGlobals()
  await fixture.dispose()
})

function runtime() {
  const send = vi.fn<typeof fetch>()
  vi.stubGlobal('fetch', send)
  const { db } = fixture
  const { keys, dispatch } = createOpenAIAccounts(createOpenAIKeyRepository(db), {
    OPENAI_API_KEY: 'legacy',
    OPENAI_KEY_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  })
  const usage = createUsageService(createUsageRepository(db), dispatch)
  const embed = () => usage.metered('query', () => provider.embed('example'))
  async function add(apiKey: string, priority: number) {
    const result = await keys.add({ apiKey, priority, enabled: true })
    if (!result.ok) throw new Error('Could not add a test key')
    return result.value.id
  }
  return { keys, usage, send, embed, add }
}

function vector() {
  return Response.json({ data: [{ embedding: Array(256).fill(1) }], usage: { prompt_tokens: 10 } })
}

it('switches once from environment to managed keys and charges the final key once', async () => {
  const { keys, usage, send, embed, add } = runtime()
  send.mockResolvedValueOnce(vector())
  await embed()
  const fallback = await add('sk-test-fallback', 20)
  const primary = await add('sk-test-primary', 10)
  await usage.configure({ budget: 201 })
  send
    .mockResolvedValueOnce(
      Response.json({ error: { code: 'insufficient_quota' } }, { status: 429 }),
    )
    .mockResolvedValueOnce(vector())
  await embed()
  expect(
    send.mock.calls.map(([, init]) => new Headers(init?.headers).get('authorization')),
  ).toEqual(['Bearer legacy', 'Bearer sk-test-primary', 'Bearer sk-test-fallback'])
  await expect(embed()).rejects.toThrow(BudgetExhausted)
  expect(send).toHaveBeenCalledTimes(3)
  expect((await keys.list()).items).toMatchObject([
    { id: primary, lastError: 'quota', cost: 0 },
    { id: fallback, cost: 1, reserved: 0, calls: 1, inputTokens: 10 },
  ])
  await keys.remove({ id: fallback })
  await keys.update({ id: primary, enabled: false })
  await usage.configure({ budget: 1000 })
  await expect(embed()).rejects.toMatchObject({ name: 'NoUsableKey' })
  expect(send).toHaveBeenCalledTimes(3)
  expect((await keys.list()).items[1]).toMatchObject({ deleted: true, calls: 1, cost: 1 })
  expect((await usage.usage()).held).toEqual([])
})

it.each(['disabled', 'removed'])(
  'skips a key %s during failover and charges the next active key on the original reservation',
  async (change) => {
    const { keys, send, embed, add } = runtime()
    const first = await add('sk-test-primary', 1)
    const second = await add('sk-test-stale', 2)
    const third = await add('sk-test-backup', 3)
    send
      .mockImplementationOnce(async () => {
        if (change === 'disabled') await keys.update({ id: second, enabled: false })
        else await keys.remove({ id: second })
        return Response.json({ error: { code: 'invalid_api_key' } }, { status: 401 })
      })
      .mockResolvedValueOnce(vector())
    await embed()
    expect(
      send.mock.calls.map(([, init]) => new Headers(init?.headers).get('authorization')),
    ).toEqual(['Bearer sk-test-primary', 'Bearer sk-test-backup'])
    expect((await keys.list()).items).toMatchObject([
      { id: first, lastError: 'invalid', calls: 0 },
      { id: second, enabled: false, calls: 0 },
      { id: third, cost: 1, reserved: 0, calls: 1 },
    ])
    expect(await orm(fixture.db).select().from(usageEvents)).toMatchObject([
      { key_id: third, outcome: 'success', cost: 1, reserved: 0 },
    ])
  },
)

it('keeps keys read-only and releases reservations when a deployment cannot open them', async () => {
  const { keys, send, add } = runtime()
  const id = await add('sk-synthetic-owner-key', 1)
  const db = fixture.db
  const store = createOpenAIKeyRepository(db)
  const original = await store.find(id)
  await store.report(id, 'quota')
  const diagnostics = await store.list()
  const unavailable = { ok: false, reason: 'vault-unavailable' }
  for (const master of [undefined, 'malformed', randomBytes(32).toString('base64')]) {
    const config = hostedOpenAIConfig({
      OPENAI_API_KEY: 'retired',
      OPENAI_KEY_ENCRYPTION_KEY: master,
    })
    const { keys: other, dispatch } = createOpenAIAccounts(store, config)
    expect(await other.list()).toMatchObject({ encryptionReady: false, environmentActive: false })
    expect(await other.test({ id })).toEqual(unavailable)
    expect(await other.update({ id, priority: 9 })).toEqual(unavailable)
    expect(await other.remove({ id })).toEqual(unavailable)
    const usage = createUsageService(createUsageRepository(db), dispatch)
    await expect(usage.metered('query', () => provider.embed('sunny'))).rejects.toMatchObject({
      name: 'NoUsableKey',
    })
    expect((await usage.usage()).held).toEqual([])
    expect(await store.list()).toEqual(diagnostics)
    await keys.update({ id, enabled: false })
    expect(await other.add({ apiKey: 'sk-test-wrong', enabled: true, priority: 1 })).toEqual(
      unavailable,
    )
    await keys.update({ id, enabled: true })
  }
  expect(await store.find(id)).toEqual(original)
  expect((await keys.list()).items).toMatchObject([{ id, priority: 1, enabled: true }])
  expect(send).not.toHaveBeenCalled()
})

it('pauses a hosted job until an explicit retry and bills both stages to the new owner key', async () => {
  const { db } = fixture
  const store = orm(db)
  const client = simulatedTelegram()
  const fileId = 'e2e_garden_by_stickoji_bot:0'
  const digest = createHash('sha256')
    .update(await client.downloadSticker(fileId))
    .digest('hex')
  const [sticker] = await store
    .insert(stickers)
    .values({ digest, format: 'webp', moving: false })
    .returning()
  await store
    .insert(telegramStickerFiles)
    .values({ sticker_id: sticker.id, file_id: fileId, file_unique_id: 'garden' })
  const [job] = await store
    .insert(jobs)
    .values({ sticker_id: sticker.id, hosted: true })
    .returning()
  const config = hostedOpenAIConfig({
    OPENAI_KEY_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  })
  const { keys } = createOpenAIAccounts(createOpenAIKeyRepository(db), config)
  const send = vi.fn<typeof fetch>().mockResolvedValueOnce(vector())
  vi.stubGlobal('fetch', send)
  const analyze = vi.fn(async () => ({
    value: {
      description: 'A face',
      text: '',
      characters: [],
      emotions: [],
      actions: [],
      intent: [],
      tags: [],
      motion: null,
    },
    inputTokens: 5,
    outputTokens: 3,
  }))
  const deliver = createHostedAnalysisWorker(
    db,
    client,
    {
      analyze: () => openAIRequest(analyze),
      embed: provider.embed,
    },
    config,
  )
  const repository = createJobRepository(db, { hosted: true })
  await deliver(job.id)
  expect(await repository.listJobs()).toMatchObject([
    { state: 'paused', error: 'No usable OpenAI key.' },
  ])
  expect(await store.select().from(usageEvents)).toMatchObject([
    { outcome: 'failed', cost: 0, reserved: 0 },
  ])
  const added = await keys.add({ apiKey: 'sk-synthetic-owner', priority: 1, enabled: true })
  if (!added.ok) throw new Error('Expected a managed key.')
  await deliver(job.id)
  expect(analyze).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
  await repository.retry(job.id, 'retry')
  await deliver(job.id)
  expect(await repository.listJobs()).toMatchObject([{ state: 'completed' }])
  expect(analyze).toHaveBeenCalledOnce()
  expect(send).toHaveBeenCalledOnce()
  expect(new Headers(send.mock.calls[0][1]?.headers).get('authorization')).toBe(
    'Bearer sk-synthetic-owner',
  )
  expect((await keys.list()).items).toMatchObject([{ id: added.value.id, calls: 2, reserved: 0 }])
})

it.runIf(process.env.DOCKER_TEST === '1')(
  'prevents two different masters from initializing the same key pool',
  async () => {
    const first = runtime()
    const second = runtime()
    const input = { apiKey: 'sk-test-initial', priority: 1, enabled: true }
    const results = await Promise.all([first.keys.add(input), second.keys.add(input)])
    expect(results.filter((result) => result.ok)).toHaveLength(1)
    expect(results).toContainEqual({ ok: false, reason: 'vault-unavailable' })
    expect((await first.keys.list()).items).toHaveLength(1)
  },
)

it('releases oversized local requests without contacting OpenAI or holding funds', async () => {
  const { send, usage } = runtime()
  const query = 'x'.repeat(40000)
  const turn = { query, history: [], remaining: 1 }
  const collections = [{ name: 'Sample', context: query }]
  const rejected = { name: 'RejectedRequest' }
  await expect(usage.metered('query', () => provider.embed(query))).rejects.toMatchObject(rejected)
  await expect(usage.metered('agent', () => provider.decide(turn))).rejects.toMatchObject(rejected)
  await expect(provider.draftCharacter!('Sample', collections)).rejects.toMatchObject(rejected)
  await expect(
    provider.analyze([Buffer.alloc(0)], { sets: [], collections }),
  ).rejects.toMatchObject(rejected)
  expect(send).not.toHaveBeenCalled()
  const report = await usage.usage()
  expect(report.held).toEqual([])
  expect(report.monthly.every((row) => row.cost === 0 && row.reserved === 0)).toBe(true)
})

it('keeps a timeout on its original key through deletion and reconciliation', async () => {
  const { keys, usage, send, embed, add } = runtime()
  const id = await add('sk-test-primary', 1)
  await add('sk-test-backup', 2)
  send.mockRejectedValueOnce(new DOMException('private', 'TimeoutError'))
  await expect(embed()).rejects.toMatchObject({ name: 'UncertainCharge' })
  expect(send).toHaveBeenCalledTimes(1)
  const { held } = await usage.usage()
  expect(held).toMatchObject([{ keyId: id, operation: 'query', reserved: 200 }])
  await keys.remove({ id })
  expect((await usage.reconcile(held[0].id, 5)).ok).toBe(true)
  expect((await keys.list()).items[0]).toMatchObject({
    id,
    lastError: 'uncertain',
    deleted: true,
    cost: 5,
    reserved: 0,
  })
  expect(await orm(fixture.db).select().from(usageEvents)).toHaveLength(1)
})
