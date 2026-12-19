import { randomBytes } from 'node:crypto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { orm } from '../platform/db.js'
import { provider } from '../platform/provider.js'
import { usageEvents } from '../platform/schema.js'
import { createOpenAIKeyRepository } from '../repositories/openai-key-store.js'
import { createUsageRepository } from '../repositories/usage-store.js'
import { dockerFixture } from '../testing/docker-fixture.js'
import { testDatabase } from '../testing/test-db.js'
import { createOpenAIAccounts } from './openai-dispatch.js'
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
