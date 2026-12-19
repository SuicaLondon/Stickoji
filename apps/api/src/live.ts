// Opt-in retrieval benchmark. Only these synthetic descriptions and queries leave this process.
import assert from 'node:assert/strict'
import { and, count, eq, sql } from 'drizzle-orm'
import { orm } from './platform/db.js'
import { collections, overrides, revisions, stickers } from './platform/schema.js'
import { dockerFixture } from './testing/docker-fixture.js'
import { createSearchRepository } from './repositories/search-store.js'
import { createUsageRepository } from './repositories/usage-store.js'
import { createSearchService } from './services/discovery.js'
import { createUsageService } from './services/usage.js'
import { dimensions } from './contracts/inference.js'
import { embeddingModel } from './platform/openai/config.js'
import { provider } from './platform/provider.js'

const scenes = [
  ['A cat lounging on the sofa, doing nothing all afternoon.', '\u3054\u308d\u3054\u308d'],
  ['A penguin waving goodbye with a raised flipper.', 'Bye!'],
  ['A cat holding an umbrella in the rain.', ''],
  ['A penguin asleep at a desk.', ''],
  ['A cat running quickly towards a train.', ''],
  ['A penguin bowing and apologizing.', 'Sorry!'],
  ['Two cats sharing a bowl of noodles.', ''],
  ['A penguin waving a white flag in surrender.', ''],
  ['A cat taking notes on the sofa while working.', ''],
  ['A cat crying beside a broken phone.', ''],
  ['A penguin holding a cake with lit candles.', ''],
  ['A cat waving a fan in the heat.', ''],
] as const
const cases = [
  { query: '\u800d\u5ee2', target: 0 },
  { query: '\u3054\u308d\u3054\u308d', target: 0 },
  { query: 'Bye!', target: 1 },
  { query: 'saying farewell', target: 1 },
  { query: 'gave up', target: 7 },
] as const

async function replay() {
  const { db, dispose } = await dockerFixture()
  try {
    const query = orm(db)
    const usage = createUsageService(createUsageRepository(db))
    const { discover } = createSearchService(createSearchRepository(db), usage, provider)
    const rows = await query
      .insert(collections)
      .values([{ name: 'A' }, { name: 'B' }])
      .returning({ id: collections.id })
    const collectionIds = rows.map(({ id }) => id)
    const ids: string[] = []
    for (const [index, [description, text]] of scenes.entries()) {
      const data = {
        description,
        text,
        characters: [],
        actions: [],
        emotions: [],
        intent: [],
        tags: [],
        motion: null,
      }
      const { value } = await provider.embed(JSON.stringify(data))
      const [{ id }] = await query
        .insert(stickers)
        .values({ digest: String(index), format: 'png', moving: false })
        .returning({ id: stickers.id })
      ids.push(id)
      await query.insert(revisions).values({
        id,
        sticker_id: id,
        model: 'fixture',
        prompt_version: '1',
        data,
        embedding: value,
        embedding_model: embeddingModel,
      })
      await query.update(stickers).set({ active_revision: id }).where(eq(stickers.id, id))
      await query.insert(overrides).values(
        collectionIds.map((collectionId) => ({
          collection_id: collectionId,
          sticker_id: id,
          mode: 'include' as const,
        })),
      )
    }
    await query
      .update(overrides)
      .set({ mode: 'exclude' })
      .where(and(eq(overrides.sticker_id, ids[0]), eq(overrides.collection_id, collectionIds[0])))
    await query.delete(overrides).where(eq(overrides.sticker_id, ids[ids.length - 1]))
    const eligible = new Set(ids.slice(0, -1))
    const [stored] = await query
      .select({ total: count() })
      .from(revisions)
      .where(eq(sql<number>`vector_dims(${revisions.embedding})`, dimensions))
    assert.equal(stored.total, scenes.length)
    console.log({
      embeddingModel,
      dimensions,
      documentCount: stored.total,
      queryCount: cases.length,
    })
    const totals = new Map<string, { hits: number; count: number }>()
    let incomplete = false
    for (const [index, { query, target }] of cases.entries()) {
      const { panels } = await discover({
        collections: collectionIds,
        query,
        mode: 'compare',
      })
      for (const p of panels) {
        const matches = p.results.map((r) => r.id)
        assert.equal(new Set(matches).size, matches.length)
        assert(matches.every((id) => eligible.has(id)))
        const rank = matches.indexOf(ids[target]) + 1
        console.log({
          case: index,
          mode: p.mode,
          status: p.status,
          rank: rank || null,
          ms: p.elapsedMs,
          calls: p.providerCalls,
          costMicros: p.costMicros,
          tools: p.tools.map((t) => t.mode),
        })
        if (p.status === 'fallback' || p.status === 'error') {
          incomplete = true
          continue
        }
        const total = totals.get(p.mode) ?? { hits: 0, count: 0 }
        total.count++
        if (rank && rank <= 8) total.hits++
        totals.set(p.mode, total)
        if (p.mode === 'text' && query === scenes[target][1]) assert.equal(rank, 1)
      }
    }
    for (const [mode, { hits, count }] of totals)
      console.log({ mode, hits, count, hitAt8: hits / count })
    assert(!incomplete, 'Provider errors or fallbacks prevent a complete comparison.')
  } finally {
    await dispose()
  }
}

await replay().catch((error) => {
  let message = 'Live check failed.'
  if (error instanceof Error) message = error.message
  console.error(message)
  process.exitCode = 1
})
