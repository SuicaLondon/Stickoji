import { testDatabase } from '../testing/test-db.js'
import { randomUUID } from 'node:crypto'
import type { Pool } from 'pg'
import sharp from 'sharp'
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest'
import { createSearchService } from '../services/discovery.js'
import { createSearchRepository } from '../repositories/search-store.js'
import { vectorMatches } from '../services/search.js'
import { discoverySchema } from '../http/schemas.js'
import { createUsageRepository } from '../repositories/usage-store.js'
import { createUsageService } from '../services/usage.js'
import type { SearchRequest } from './contracts.js'
import type { Provider, Turn } from '../contracts/inference.js'
import { provider } from '../platform/provider.js'

const first = randomUUID()
const second = randomUUID()
const included = randomUUID()
const unrelated = randomUUID()
const measured = <T>(value: T) => ({ value, inputTokens: 20, outputTokens: 10 })
const fake = (decide: Provider['decide']): Provider => ({
  analyze: vi.fn(),
  embed: vi.fn().mockRejectedValue(new Error('Offline')),
  decide: vi.fn(decide),
})
const description = { mode: 'description' as const, query: 'lounging' }
const lookup = async () => measured({ calls: [description], ids: [], clarification: null })
const query = 'slacking off'
let db: Pool
let repository: ReturnType<typeof createSearchRepository>
let usage: ReturnType<typeof createUsageService>

function discover(ai: Provider, input: SearchRequest) {
  return createSearchService(repository, usage, ai).discover(input)
}

async function sticker(id: string, text: string, description: string) {
  await db.query(
    "INSERT INTO stickers(id,digest,format,moving,manual_tags) VALUES ($1,$2,'png',false,'{rest}')",
    [id, id],
  )
  await db.query(
    `INSERT INTO revisions (id,sticker_id,model,prompt_version,data,embedding,embedding_model)
    VALUES($1,$1,'test','1',$2,$3,'test')`,
    [
      id,
      JSON.stringify({
        text,
        description,
        characters: ['Mochi the cat'],
        actions: ['relaxing'],
        intent: ['taking a break'],
        emotions: ['Sleepy'],
        tags: ['holiday'],
      }),
      JSON.stringify(Array(256).fill(1)),
    ],
  )
  await db.query('UPDATE stickers SET active_revision=id WHERE id=$1', [id])
}

beforeAll(async () => {
  db = await testDatabase()
  repository = createSearchRepository(db)
  usage = createUsageService(createUsageRepository(db))
  await db.query("INSERT INTO collections(id,name) VALUES($1,'first'),($2,'second')", [
    first,
    second,
  ])
  await sticker(included, 'Good\nnight', 'cat lounging')
  await sticker(unrelated, 'Good night', 'cat lounging')
  await db.query("INSERT INTO overrides VALUES($1,$3,'exclude'),($2,$3,'include')", [
    first,
    second,
    included,
  ])
})
afterAll(async () => {
  await db?.end()
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('skips inference for missing selections or collections with no eligible stickers', async () => {
  const ai = fake(lookup)
  for (const collections of [[], [first]]) {
    const data = await discover(ai, { query, collections, mode: 'compare' })
    expect(data.selectionRequired).toBe(!collections.length)
    expect(data.panels.every((panel) => panel.results.length === 0)).toBe(true)
  }
  expect(ai.decide).not.toHaveBeenCalled()
  expect(ai.embed).not.toHaveBeenCalled()
})

it('finds verbatim lettering, fragments and tags without leaking out-of-scope stickers', async () => {
  const ai = fake(lookup)
  for (const term of ['Good night', 'night', 'lounging', 'rest', 'holiday', 'relaxing']) {
    let mode: 'text' | 'description' = 'description'
    if (term.includes('night')) mode = 'text'
    const data = await discover(ai, { query: term, collections: [first, second], mode })
    expect(data.panels[0]).toMatchObject({
      status: 'ok',
      providerCalls: 0,
      results: [{ id: included, text: 'Good\nnight' }],
    })
  }
})

it('revises slang through description search, rejects unseen IDs and stops without embedding', async () => {
  const ai = fake(async ({ history }: Turn) => {
    const calls = []
    if (history.length === 0) calls.push({ ...description, query: 'unmatched' })
    if (history.length === 1) calls.push(description)
    return measured({ calls, ids: [unrelated, included, included], clarification: null })
  })
  const data = await discover(ai, { query, collections: [first, second], mode: 'agent' })
  expect(data.panels[0]).toMatchObject({
    status: 'ok',
    providerCalls: 3,
    inputTokens: 60,
    outputTokens: 30,
    results: [{ id: included }],
    tools: [{ count: 0 }, { count: 1 }],
  })
  expect(ai.embed).not.toHaveBeenCalled()
})

it('counts parallel failed tool attempts against the default and a reduced limit', async () => {
  const ai = fake(async () =>
    measured({
      calls: Array(6).fill({ mode: 'vector', query: 'rest' }),
      ids: [],
      clarification: null,
    }),
  )
  for (const limit of [5, 2]) {
    if (limit === 2) await usage.configure({ toolLimit: limit })
    const data = await discover(ai, { query, collections: [second], mode: 'agent' })
    expect(data.panels[0]).toMatchObject({
      status: 'error',
      providerCalls: limit + 1,
      toolLimit: limit,
      costMicros: null,
    })
    expect(data.panels[0].tools).toHaveLength(limit)
  }
  expect(ai.embed).toHaveBeenCalledTimes(7)
  await usage.configure({ toolLimit: 5 })
})

it('keeps keywords available without calling the provider when the monthly budget is zero', async () => {
  const ai = fake(lookup)
  const { budget } = await usage.settings()
  await usage.configure({ budget: 0 })
  try {
    const { panels } = await discover(ai, {
      ...description,
      collections: [second],
      mode: 'compare',
    })
    expect(panels.map((panel) => panel.status)).toEqual(['ok', 'ok', 'fallback', 'fallback'])
    expect(panels[1].results[0]?.id).toBe(included)
    expect(panels.every((panel) => !panel.providerCalls)).toBe(true)
    expect(ai.decide).not.toHaveBeenCalled()
    expect(ai.embed).not.toHaveBeenCalled()
  } finally {
    await usage.configure({ budget })
  }
})

it('keeps working panels and identifies provider fallbacks', async () => {
  const ai = fake(async () => {
    throw new Error('private details')
  })
  const data = discoverySchema.parse(
    await discover(ai, { query: 'lounging', collections: [second], mode: 'compare' }),
  )
  expect(data.panels.map((panel) => panel.status)).toEqual(['ok', 'ok', 'fallback', 'fallback'])
  expect(
    data.panels
      .slice(2)
      .every((panel) => panel.actualMode === 'description' && panel.results[0]?.id === included),
  ).toBe(true)
  expect(JSON.stringify(data)).not.toContain('private details')
})

it('rechecks membership after the agent has seen an eligible candidate', async () => {
  const ai = fake(async ({ history }) => {
    if (!history.length) return lookup()
    await db.query("UPDATE overrides SET mode='exclude' WHERE collection_id=$1", [second])
    return measured({ calls: [], ids: [included], clarification: null })
  })
  const data = await discover(ai, { query, collections: [second], mode: 'agent' })
  expect(data.panels[0].results).toEqual([])
  await db.query("UPDATE overrides SET mode='include' WHERE collection_id=$1", [second])
})

it('requests the configured vector dimensions and disables transparent provider retries', async () => {
  vi.stubEnv('OPENAI_API_KEY', 'test-only')
  const send = vi.fn(async (_url: unknown, request: RequestInit) => {
    const body = JSON.parse(String(request.body))
    expect(body).toMatchObject({ model: 'text-embedding-3-small', dimensions: 256 })
    return Response.json({ error: { message: 'rate limit' } }, { status: 429 })
  })
  vi.stubGlobal('fetch', send)
  await expect(provider.embed('lounging')).rejects.toMatchObject({ statusCode: 429 })
  expect(send).toHaveBeenCalledTimes(1)
})

it('returns scoped synthetic cosine matches and counts embedding requests separately', async () => {
  const ai = fake(async ({ history }) => {
    if (history.length) return measured({ calls: [], ids: [included], clarification: null })
    return measured({
      calls: [{ mode: 'vector' as const, query: 'lying down' }],
      ids: [],
      clarification: null,
    })
  })
  ai.embed = vi.fn(async () => ({ value: Array(256).fill(1), inputTokens: 3, outputTokens: 0 }))
  const data = await discover(ai, { collections: [first, second], query, mode: 'compare' })
  const [, , vector, agent] = data.panels
  expect(vector).toMatchObject({
    status: 'ok',
    providerCalls: 1,
    inputTokens: 3,
    outputTokens: 0,
    costMicros: 1,
    results: [{ id: included, score: 1 }],
  })
  expect(agent).toMatchObject({
    status: 'ok',
    providerCalls: 3,
    tools: [{ mode: 'vector', count: 1 }],
    results: [{ id: included }],
  })
  expect(ai.embed).toHaveBeenCalledWith('lying down')
})

it('preserves every complete quote even when nine eligible stickers share it', async () => {
  const collection = randomUUID()
  await db.query("INSERT INTO collections(id,name) VALUES($1,'quotes')", [collection])
  for (let i = 0; i < 10; i++) {
    const id = randomUUID()
    let lettering = 'Hello'
    if (i === 0) lettering = 'Hello there'
    await sticker(id, lettering, 'Greeting')
    await db.query("INSERT INTO overrides VALUES($1,$2,'include')", [collection, id])
  }
  const {
    panels: [panel],
  } = await discover(fake(lookup), { mode: 'text', query: 'Hello', collections: [collection] })
  expect(panel.results).toHaveLength(9)
  expect(panel.results.every((result) => result.text === 'Hello')).toBe(true)
})

it('passes a structured analysis through the SDK without retaining provider data', async () => {
  vi.stubEnv('OPENAI_API_KEY', 'test-only')
  const value = {
    description: 'A cat',
    text: 'Hi!',
    characters: [{ species: 'cat', candidate: null }],
    keywords: { en: ['hello'], 'zh-TW': ['哈囉'], 'zh-CN': ['哈喽'], ja: ['こんにちは'] },
    actions: [],
    emotions: [],
    intent: [],
    tags: [],
    motion: null,
  }
  const send = vi.fn(async (_url: unknown, request: RequestInit) => {
    const body = JSON.parse(String(request.body))
    expect(body).toMatchObject({ model: 'gpt-6-luna', store: false, max_output_tokens: 1536 })
    expect(body.input.find((m: { role: string }) => m.role === 'user').content[1].type).toBe(
      'input_image',
    )
    return Response.json({
      id: 'test',
      created_at: 123,
      model: 'gpt-6-luna',
      status: 'completed',
      output: [
        {
          id: 'msg_test',
          role: 'assistant',
          type: 'message',
          status: 'completed',
          content: [{ type: 'output_text', text: JSON.stringify(value), annotations: [] }],
        },
      ],
      usage: { input_tokens: 30, output_tokens: 10, total_tokens: 40 },
    })
  })
  vi.stubGlobal('fetch', send)
  const image = await sharp({ create: { width: 8, height: 8, channels: 3, background: 'red' } })
    .png()
    .toBuffer()
  await expect(provider.analyze([image])).resolves.toEqual({
    value: { ...value, characters: ['cat'], characterIds: [null] },
    inputTokens: 30,
    outputTokens: 10,
  })
  expect(send).toHaveBeenCalledTimes(1)
})

it('rejects weak nearest neighbors when there is no relevant sticker', async () => {
  const ai = fake(lookup)
  const queryVector = Array(256).fill(0)
  queryVector[0] = 1
  ai.embed = async () => measured(queryVector)
  const { panels } = await discover(ai, {
    query: 'sleeping',
    collections: [second],
    mode: 'vector',
  })
  expect(panels[0].results).toEqual([])
})

it('never publishes unreviewed candidates after spending the last tool call', async () => {
  const ai = fake(async ({ remaining }) =>
    measured({
      calls: Array(remaining).fill({ mode: 'description', query: 'cat sleeping' }),
      ids: [],
      clarification: null,
    }),
  )
  const {
    panels: [panel],
  } = await discover(ai, { query: 'sleeping', collections: [second], mode: 'agent' })
  expect(panel.tools).toHaveLength(5)
  expect(panel.results).toEqual([])
  expect(ai.decide).toHaveBeenCalledTimes(2)
})

it('ignores filler words and punctuation in multi-word description queries', async () => {
  const search = async (query: string) => {
    const { panels } = await discover(fake(lookup), {
      query,
      collections: [second],
      mode: 'description',
    })
    return panels[0].results
  }
  expect(await search('cute cartoon character sleeping in a bed')).toEqual([])
  expect(await search('sleeping, lounging, asleep')).toMatchObject([{ id: included }])
})

it('uses the last tool results for a final decision without spending another tool call', async () => {
  const ai = fake(async ({ remaining, history }) => {
    if (remaining)
      return measured({ calls: Array(remaining).fill(description), ids: [], clarification: null })
    return measured({
      calls: [],
      ids: [unrelated, history.at(-1)!.results[0].id],
      clarification: null,
    })
  })
  const {
    panels: [panel],
  } = await discover(ai, { query, collections: [second], mode: 'agent' })
  expect(panel.results).toMatchObject([{ id: included }])
  expect(panel.tools).toHaveLength(5)
  expect(panel.providerCalls).toBe(2)
})

it('drops the distant vector tail even when it clears the absolute floor', () => {
  const ranked = [0.39, 0.37, 0.3].map((score) => ({
    id: randomUUID(),
    text: '',
    description: '',
    score,
  }))
  expect(vectorMatches(ranked)).toEqual(ranked.slice(0, 2))
})

it.each([
  { scores: [0.4916, 0.4912, 0.4525, 0.4453], count: 2 },
  { scores: [0.49, 0.489, 0.485, 0.45], count: 3 },
  { scores: [0.49, 0.489, 0.48, 0.469], count: 4 },
  { scores: [0.428, 0.377], count: 2 },
  { scores: [0.29, 0.273, 0.237], count: 3 },
])('keeps $count vector matches for scores $scores', ({ scores, count }) => {
  const ranked = scores.map((score) => ({ id: randomUUID(), text: '', description: '', score }))
  expect(vectorMatches(ranked)).toEqual(ranked.slice(0, count))
})

it('lets the agent review weak vector candidates against the lettering', async () => {
  const ai = fake(async ({ history }) => {
    if (!history.length) {
      return measured({
        calls: [{ mode: 'vector' as const, query: 'bedtime' }],
        ids: [],
        clarification: null,
      })
    }
    const ids = history[0].results
      .filter((item) => item.evidence?.includes('taking a break'))
      .map(({ id }) => id)
    return measured({ calls: [], ids, clarification: null })
  })
  ai.embed = async () => measured([1, ...Array(255).fill(0)])
  const { panels } = await discover(ai, {
    query: 'good night',
    collections: [second],
    mode: 'agent',
  })
  expect(panels[0].results).toMatchObject([{ id: included }])
  expect(panels[0].results[0]).not.toHaveProperty('evidence')
})

it('lets a base word match an emotion and shows the agent why it matched', async () => {
  const ai = fake(async ({ history }) => {
    if (!history.length)
      return measured({
        calls: [{ mode: 'description' as const, query: 'sleep' }],
        ids: [],
        clarification: null,
      })
    const matches = history[0].results.filter((row) => row.evidence?.includes('Sleepy'))
    return measured({ calls: [], ids: matches.map((row) => row.id), clarification: null })
  })
  const { panels } = await discover(ai, {
    query: 'sleep',
    collections: [second],
    mode: 'agent',
  })
  expect(panels[0].results).toMatchObject([{ id: included }])
  expect(panels[0].results[0]).not.toHaveProperty('evidence')
})

it('distinguishes missing analyses from an ambiguous query without exposing unreviewed stickers', async () => {
  const collectionId = randomUUID()
  const pending = randomUUID()
  await db.query("INSERT INTO collections(id,name) VALUES($1,'incomplete')", [collectionId])
  await db.query("INSERT INTO stickers(id,digest,format,moving) VALUES($1,'pending','png',false)", [
    pending,
  ])
  await db.query("INSERT INTO overrides VALUES($1,$2,'include'),($1,$3,'include')", [
    collectionId,
    included,
    pending,
  ])
  const input = { query: 'cry', mode: 'agent' as const, collections: [collectionId] }
  const ai = fake(async () => measured({ calls: [], ids: [], clarification: null }))
  const { panels } = await discover(ai, input)
  expect(panels[0]).toMatchObject({
    status: 'ok',
    results: [],
    message: expect.stringContaining('1 of 2'),
  })
  const ambiguous = fake(async () =>
    measured({ calls: [], ids: [], clarification: 'Which character?' }),
  )
  const response = await discover(ambiguous, input)
  expect(response.panels[0]).toMatchObject({ status: 'clarify', message: 'Which character?' })
})

it('gives the agent only selected series hints and the matching character evidence', async () => {
  const id = randomUUID()
  const context = 'Mochi is a cat in this series.'
  await db.query("INSERT INTO collections(id,name,context) VALUES($1,'Mascots',$2)", [id, context])
  await db.query("INSERT INTO overrides VALUES($1,$2,'include')", [id, included])
  const ai = fake(async ({ history }) => {
    if (!history.length) return lookup()
    return measured({ calls: [], ids: [included], clarification: null })
  })
  const { panels } = await discover(ai, {
    query: 'mascot relaxing',
    collections: [id],
    mode: 'agent',
  })
  const turns = vi.mocked(ai.decide).mock.calls.map(([turn]) => turn)
  expect(turns).toHaveLength(2)
  for (const turn of turns) expect(turn.collections).toEqual([{ name: 'Mascots', context }])
  expect(turns[1].history[0].results[0].evidence).toContain('Mochi the cat')
  expect(JSON.stringify(panels)).not.toContain(context)
})
