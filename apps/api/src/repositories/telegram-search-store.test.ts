import { eq, sql } from 'drizzle-orm'
import type { Pool } from 'pg'
import { expect, it } from 'vitest'
import { type Analysis, dimensions } from '../contracts/inference.js'
import { orm, transaction } from '../platform/db.js'
import {
  characters,
  characterVariants,
  collections,
  collectionSubscriptions,
  overrides,
  privateSearchTurns,
  revisions,
  stickerCharacters,
  stickers,
  telegramStickerFiles,
} from '../platform/schema.js'
import { dockerFixture } from '../testing/docker-fixture.js'
import { testDatabase } from '../testing/test-db.js'
import { createSubscriptionRepository } from './subscription-store.js'
import {
  createTelegramSearchRepository,
  deleteExpiredSearchTurns,
} from './telegram-search-store.js'
import { createSearchRepository } from './search-store.js'
import { createUsageRepository } from './usage-store.js'

async function fixture() {
  if (process.env.DOCKER_TEST === '1') return dockerFixture('inline_')
  const db = await testDatabase()
  return { db, dispose: () => db.end() }
}

it('browses and ranks scoped stickers, including manually tagged ones without analysis', async () => {
  const { db, dispose } = await fixture()
  try {
    const store = orm(db)
    const [cats, winter, hidden] = await store
      .insert(collections)
      .values([{ name: 'Nekopen' }, { name: 'Winter' }, { name: 'Hidden' }])
      .returning()
    await store.insert(collectionSubscriptions).values([
      { collection_id: cats.id, telegram_user_id: 1n },
      { collection_id: winter.id, telegram_user_id: 1n },
      { collection_id: hidden.id, telegram_user_id: 2n },
    ])
    const [tagged, exact, other, local] = await store
      .insert(stickers)
      .values(
        ['a', 'b', 'c', 'd'].map((value) => ({
          digest: value.repeat(64),
          format: 'webp',
          moving: false,
          manual_tags: ['耍廢'],
        })),
      )
      .returning()
    await store.insert(telegramStickerFiles).values([
      { sticker_id: tagged.id, file_id: 'tagged', file_unique_id: 'a' },
      { sticker_id: tagged.id, file_id: 'duplicate', file_unique_id: 'b' },
      { sticker_id: exact.id, file_id: 'exact', file_unique_id: 'c' },
      { sticker_id: other.id, file_id: 'other', file_unique_id: 'd' },
    ])
    await store.insert(overrides).values([
      { collection_id: cats.id, sticker_id: tagged.id, mode: 'include' },
      { collection_id: winter.id, sticker_id: tagged.id, mode: 'include' },
      { collection_id: cats.id, sticker_id: exact.id, mode: 'include' },
      { collection_id: cats.id, sticker_id: local.id, mode: 'include' },
      { collection_id: hidden.id, sticker_id: other.id, mode: 'include' },
    ])
    const [revision] = await store
      .insert(revisions)
      .values({
        sticker_id: exact.id,
        model: 'test',
        prompt_version: 'test',
        embedding_model: 'test',
        embedding: Array(dimensions).fill(1),
        data: {
          text: '耍廢',
          description: 'A cat resting',
          characters: ['cat'],
          actions: [],
          emotions: [],
          intent: [],
          tags: [],
          motion: null,
        },
      })
      .returning({ id: revisions.id })
    await store
      .update(stickers)
      .set({ active_revision: revision.id })
      .where(eq(stickers.id, exact.id))
    const repository = createTelegramSearchRepository(db)
    const subscriptions = createSubscriptionRepository(db)
    expect(
      (await subscriptions.listCollections(1)).filter((c) => c.subscribed).map((c) => c.id),
    ).toEqual([cats.id, winter.id])
    const scope = [cats.id, winter.id, hidden.id]
    const personal = createSearchRepository(db, 1)
    const { ids } = await personal.scope(scope)
    const expectedIds = [tagged.id, exact.id].sort()
    expect(ids.sort()).toEqual(expectedIds)
    const page = await repository.browse(1, cats.id, 0, 9)
    expect(page.map(({ id }) => id)).toEqual(expectedIds)
    expect(page).toContainEqual({ id: tagged.id, fileId: 'tagged' })
    await expect(repository.browse(1, cats.id, 0, 1)).resolves.toEqual([page[0]])
    await expect(repository.browse(1, cats.id, 1, 1)).resolves.toEqual([page[1]])
    await expect(repository.browse(1, hidden.id, 0, 9)).resolves.toEqual([])
    await expect(repository.browse(1, winter.id, 0, 9)).resolves.toEqual([
      { id: tagged.id, fileId: 'tagged' },
    ])
    expect(await repository.deliveryFile(1, scope, other.id)).toBeUndefined()
    const match = { mode: 'description' as const, query: '耍廢', terms: ['耍廢'] }
    const options = { collections: scope, limit: 8, snapshot: ids, includeEvidence: true }
    const results = await personal.lookupDocuments(options, match)
    expect(results.map(({ id }) => id).sort()).toEqual(ids)
    expect(results.find(({ id }) => id === tagged.id)).toMatchObject({
      text: '',
      description: '',
      evidence: expect.stringContaining('耍廢'),
    })
    expect(await personal.lookupDocuments({ ...options, moving: true }, match)).toEqual([])
    await expect(repository.search(1, scope, '耍廢', 0, 9)).resolves.toEqual([
      { id: exact.id, fileId: 'exact' },
      { id: tagged.id, fileId: 'tagged' },
    ])
    await expect(repository.search(2, scope, '耍廢', 0, 9)).resolves.toEqual([
      { id: other.id, fileId: 'other' },
    ])
    await expect(repository.search(1, scope, 'cat resting', 0, 9)).resolves.toEqual([
      { id: exact.id, fileId: 'exact' },
    ])
    await expect(repository.search(1, scope, '耍廢', 1, 1)).resolves.toEqual([
      { id: tagged.id, fileId: 'tagged' },
    ])
    await store
      .update(overrides)
      .set({ mode: 'exclude' })
      .where(eq(overrides.collection_id, winter.id))
    await expect(repository.browse(1, winter.id, 0, 9)).resolves.toEqual([])
    await expect(repository.search(1, [winter.id], '耍廢', 0, 9)).resolves.toEqual([])
    await expect(repository.search(1, scope, '耍廢', 0, 9)).resolves.toHaveLength(2)

    await expect(subscriptions.unsubscribe('1', cats.id)).resolves.toMatchObject({ removed: true })
    await expect(repository.browse(1, cats.id, 0, 9)).resolves.toEqual([])
    expect(await personal.lookupDocuments(options, match)).toEqual([])
    expect(await repository.deliveryFile(1, scope, exact.id)).toBeUndefined()
    await expect(repository.search(1, scope, '耍廢', 0, 9)).resolves.toEqual([])
    await expect(repository.search(2, scope, '耍廢', 0, 9)).resolves.toEqual([
      { id: other.id, fileId: 'other' },
    ])
  } finally {
    await dispose()
  }
}, 15000)

async function keywordFixture(db: Pool) {
  const store = orm(db)
  const [scope] = await store.insert(collections).values({ name: 'Nekopen' }).returning()
  await store
    .insert(collectionSubscriptions)
    .values({ collection_id: scope.id, telegram_user_id: 1n })
  const { search } = createTelegramSearchRepository(db)
  async function find(query: string, offset = 0, limit = 10) {
    const rows = await search(1, [scope.id], query, offset, limit)
    return rows.map(({ fileId }) => fileId)
  }

  async function publish(id: string, data: Partial<Analysis>) {
    const [revision] = await store
      .insert(revisions)
      .values({
        sticker_id: id,
        model: 'test',
        prompt_version: 'test',
        embedding_model: 'test',
        embedding: Array(dimensions).fill(1),
        data: {
          text: '',
          description: 'A nap',
          characters: [],
          actions: [],
          emotions: [],
          intent: [],
          tags: [],
          motion: null,
          ...data,
        },
      })
      .returning({ id: revisions.id })
    await store.update(stickers).set({ active_revision: revision.id }).where(eq(stickers.id, id))
  }

  const keywords = {
    en: ['Lazy', 'doing nothing'],
    'zh-TW': ['耍廢'],
    'zh-CN': ['摆烂'],
    ja: ['ごろごろ'],
  }
  const [exact, tagged, translated, partial, legacy] = await store
    .insert(stickers)
    .values(
      ['a', 'b', 'c', 'd', 'e'].map((key) => ({
        digest: key.repeat(64),
        format: 'webp',
        moving: false,
      })),
    )
    .returning()
  const files = { exact, tagged, translated, partial, legacy }
  for (const [name, sticker] of Object.entries(files)) {
    await store.insert(telegramStickerFiles).values({
      sticker_id: sticker.id,
      file_id: name,
      file_unique_id: name,
    })
    await store.insert(overrides).values({
      sticker_id: sticker.id,
      collection_id: scope.id,
      mode: 'include',
    })
  }
  return { store, scope, files, keywords, publish, find, search }
}

it('searches all keyword locales on the active revision while preserving rank and scope', async () => {
  const { db, dispose } = await fixture()
  try {
    const { store, scope, files, keywords, publish, find, search } = await keywordFixture(db)
    const { exact, tagged, translated, partial, legacy } = files
    await store
      .update(stickers)
      .set({ manual_tags: ['lazy'] })
      .where(eq(stickers.id, tagged.id))
    await publish(exact.id, { text: 'lazy' })
    await publish(translated.id, { keywords })
    await publish(partial.id, { keywords: { ...keywords, en: ['a lazy day'] } })
    await publish(legacy.id, { tags: ['lazy'] })
    expect(await find('ＬＡＺＹ')).toEqual(['exact', 'tagged', 'translated', 'partial', 'legacy'])
    expect(await find('lazy', 2, 2)).toEqual(['translated', 'partial'])
    expect(await find('doing nothing')).toEqual(['translated'])
    expect((await find('耍廢 摆烂 ごろごろ lazy nap')).sort()).toEqual(['partial', 'translated'])
    expect(await find('耍廢 crying')).toEqual([])
    for (const query of ['zh-TW', 'ja', '[', '"']) expect(await find(query)).toEqual([])
    expect(await search(2, [scope.id], '耍廢', 0, 10)).toEqual([])

    const [pen] = await store.insert(characters).values({ name: 'Pen-chan' }).returning()
    const [variant] = await store
      .insert(characterVariants)
      .values({
        characterId: pen.id,
        name: 'Tabby',
        visualFeatures: 'Stripes',
        costume: true,
      })
      .returning()
    await store.insert(stickerCharacters).values([
      {
        characterId: pen.id,
        stickerId: translated.id,
        inferred: true,
        inferredVariantId: variant.id,
      },
      { characterId: pen.id, stickerId: partial.id, inferred: true },
    ])
    expect(await find('Pen-chan Tabby 耍廢')).toEqual(['translated'])
    await publish(translated.id, { keywords: { ...keywords, 'zh-TW': ['晚安'] } })
    expect(await find('Pen-chan Tabby 耍廢')).toEqual([])
    expect(await find('Pen-chan 晚安')).toEqual(['translated'])
    expect(await find('耍廢')).toEqual(['partial'])
  } finally {
    await dispose()
  }
}, 15000)

it('keeps costume and action queries within sender subscriptions across locales', async () => {
  const { db, dispose } = await fixture()
  try {
    const { store, scope, files, publish, search } = await keywordFixture(db)
    const [shared] = await store.insert(collections).values({ name: 'Outdoors' }).returning()
    await store.insert(collectionSubscriptions).values([
      { collection_id: shared.id, telegram_user_id: 1n },
      { collection_id: shared.id, telegram_user_id: 2n },
    ])
    await store.insert(overrides).values({
      collection_id: shared.id,
      sticker_id: files.partial.id,
      mode: 'include',
    })

    const [moro] = await store
      .insert(characters)
      .values({ name: 'Moro', aliases: ['\u6cab\u6d1b', '\u30e2\u30ed'] })
      .returning()
    const [dragon] = await store
      .insert(characterVariants)
      .values({
        characterId: moro.id,
        name: 'Dragon',
        aliases: ['\u9f8d\u88dd', '\u9f99\u88c5', '\u30c9\u30e9\u30b4\u30f3'],
        visualFeatures: 'Green wings',
        costume: true,
      })
      .returning()
    const wearer = { characterId: moro.id, inferred: true }
    await store.insert(stickerCharacters).values([
      { ...wearer, stickerId: files.translated.id, inferredVariantId: dragon.id },
      { ...wearer, stickerId: files.partial.id },
      { ...wearer, stickerId: files.legacy.id, inferredVariantId: dragon.id },
    ])
    const keywords = {
      en: ['flying a kite'],
      'zh-TW': ['\u653e\u98a8\u7b8f'],
      'zh-CN': ['\u653e\u98ce\u7b5d'],
      ja: ['\u51e7\u63da\u3052'],
    }
    await publish(files.translated.id, { keywords })
    await publish(files.partial.id, { keywords })
    await publish(files.legacy.id, { description: 'Reading a map' })

    const both = [scope.id, shared.id]
    for (const query of [
      'Moro Dragon flying a kite',
      '\u6cab\u6d1b\u9f8d\u88dd\u653e\u98a8\u7b8f',
      '\u6cab\u6d1b\u9f99\u88c5\u653e\u98ce\u7b5d',
      '\u30e2\u30ed\u30c9\u30e9\u30b4\u30f3\u51e7\u63da\u3052',
    ]) {
      expect(await search(1, both, query, 0, 8)).toEqual([
        { id: files.translated.id, fileId: 'translated' },
      ])
      expect(await search(2, both, query, 0, 8)).toEqual([])
    }
    expect(await search(2, both, 'Moro flying a kite', 0, 8)).toEqual([
      { id: files.partial.id, fileId: 'partial' },
    ])
    expect(await search(1, both, 'Moro flying a kite', 0, 8)).toHaveLength(2)
    expect(await search(1, both, 'Moro Dragon \u{1f6f6}', 0, 8)).toEqual([])
  } finally {
    await dispose()
  }
}, 15000)

it('appends whole-phrase synonyms without changing scope, rank or page boundaries', async () => {
  const { db, dispose } = await fixture()
  try {
    const { store, scope, files, publish, find, search } = await keywordFixture(db)
    const { exact, tagged, translated, partial, legacy } = files
    await publish(exact.id, { description: 'A cell phone' })
    await store
      .update(stickers)
      .set({ manual_tags: ['Smartphone'] })
      .where(eq(stickers.id, tagged.id))
    await publish(translated.id, {
      keywords: { en: [], 'zh-TW': [], 'zh-CN': [], ja: ['\u30b9\u30de\u30db'] },
    })
    await publish(partial.id, {
      description: 'A smartphone is missing',
      keywords: { en: ['smartphone case', 'mobile', 'phone'], 'zh-TW': [], 'zh-CN': [], ja: [] },
    })
    await publish(legacy.id, { tags: ['phone case'] })

    const matches = await find('Cell   phone')
    expect(matches[0]).toBe('exact')
    expect(matches.slice(1).sort()).toEqual(['tagged', 'translated'])
    expect(await find('cell phone', 1, 2)).toEqual(matches.slice(1))
    expect(await find('cell phone', 3, 2)).toEqual([])
    expect(await find('red cell phone')).toEqual([])
    expect(await find('no cell phone')).toEqual([])
    expect(await search(2, [scope.id], 'cell phone', 0, 8)).toEqual([])

    const [pen] = await store.insert(characters).values({ name: 'Pen-chan' }).returning()
    const [tabby] = await store
      .insert(characterVariants)
      .values({ characterId: pen.id, name: 'Tabby', visualFeatures: 'Stripes', costume: true })
      .returning()
    await store.insert(stickerCharacters).values([
      {
        characterId: pen.id,
        stickerId: translated.id,
        inferred: true,
        inferredVariantId: tabby.id,
      },
      { characterId: pen.id, stickerId: tagged.id, inferred: true },
    ])
    expect(await find('Pen-chan Tabby cell phone')).toEqual(['translated'])
    await publish(translated.id, { description: 'A cat costume' })
    expect(await find('Pen-chan Tabby cell phone')).toEqual([])
  } finally {
    await dispose()
  }
}, 15000)

it('keeps intense reactions distinct from nearby moods and unsupported actions', async () => {
  const { db, dispose } = await fixture()
  try {
    const { files, publish, keywords, find } = await keywordFixture(db)
    await publish(files.translated.id, { keywords: { ...keywords, en: ['bawling', 'head pat'] } })
    await publish(files.partial.id, { keywords: { ...keywords, en: ['sad', 'crying', 'bow'] } })
    await publish(files.legacy.id, { keywords: { ...keywords, en: ['tears of laughter'] } })
    expect(await find('crying my eyes out')).toEqual(['translated'])
    expect(await find('\u6478\u6478\u982d')).toEqual(['translated'])
    expect(await find('bowing together')).toEqual([])
    expect(await find('head pat crying')).toEqual([])
    expect(await find('crying my eyes out.*')).toEqual([])
  } finally {
    await dispose()
  }
}, 15000)

it('deduplicates paid turns and enforces the latest daily allowance per sender', async () => {
  const { db, dispose } = await fixture()
  try {
    const { claimTurn } = createTelegramSearchRepository(db)
    const settings = createUsageRepository(db)
    await settings.configure({ dailySearchLimit: 2 })
    expect(await claimTurn(1, 100)).toBe('claimed')
    expect(await claimTurn(1, 100)).toBe('duplicate')
    if (process.env.DOCKER_TEST === '1') {
      const both = await Promise.all([claimTurn(1, 101), claimTurn(1, 102)])
      expect(both.sort()).toEqual(['claimed', 'limit'])
    } else {
      expect(await claimTurn(1, 101)).toBe('claimed')
      expect(await claimTurn(1, 102)).toBe('limit')
    }
    expect(await claimTurn(2, 103)).toBe('claimed')
    await settings.configure({ dailySearchLimit: 0 })
    expect(await claimTurn(2, 104)).toBe('limit')
  } finally {
    await dispose()
  }
}, 15000)

it('deletes only turns older than 24 hours and preserves daily limits', async () => {
  const { db, dispose } = await fixture()
  try {
    await createUsageRepository(db).configure({ dailySearchLimit: 1 })
    // PostgreSQL keeps now() fixed within a transaction, including the exact cutoff.
    await transaction(db, async (client) => {
      const store = orm(client)
      const expired = sql`now() - interval '24 hours 1 second'`
      const cutoff = sql`now() - interval '24 hours'`
      await store.insert(privateSearchTurns).values([
        { telegram_user_id: 1n, update_id: 1n, created_at: expired },
        { telegram_user_id: 2n, update_id: 2n, created_at: expired },
        { telegram_user_id: 1n, update_id: 3n, created_at: cutoff },
        { telegram_user_id: 2n, update_id: 4n },
      ])
      const kept = store
        .select({ id: privateSearchTurns.update_id })
        .from(privateSearchTurns)
        .orderBy(privateSearchTurns.update_id)
      await deleteExpiredSearchTurns(client)
      expect(await kept).toEqual([{ id: 3n }, { id: 4n }])
      await deleteExpiredSearchTurns(client)
      expect(await kept).toEqual([{ id: 3n }, { id: 4n }])
    })

    const { claimTurn } = createTelegramSearchRepository(db)
    expect(await claimTurn(1, 3)).toBe('duplicate')
    expect(await claimTurn(1, 5)).toBe('claimed')
    expect(await claimTurn(2, 6)).toBe('limit')
  } finally {
    await dispose()
  }
}, 15000)

it('uses word boundaries for filtering and ranking while allowing common endings', async () => {
  const { db, dispose } = await fixture()
  try {
    const { files, publish, keywords, find } = await keywordFixture(db)
    await publish(files.legacy.id, {
      text: 'White train',
      description: 'A cat catches a ball, looking sleepy and crying.',
      tags: ['scarf', 'heartbroken'],
    })
    await publish(files.partial.id, { text: 'White', keywords: { ...keywords, en: ['say hi'] } })
    await publish(files.exact.id, { keywords: { ...keywords, en: ['hi'] } })
    await publish(files.translated.id, { text: 'catch the ball', tags: ['hearts', 'okay'] })
    for (const term of ['rain', 'car', '.*', 'a|b', '[', '\\', '(?=cat)', 'ball$'])
      expect(await find(term)).toEqual([])
    expect(await find('heart')).toEqual(['translated'])
    expect(await find('ok')).toEqual(['translated'])
    expect(await find('hi')).toEqual(['exact', 'partial'])
    for (const term of ['sleep', 'cry', 'cat']) expect(await find(term)).toEqual(['legacy'])
  } finally {
    await dispose()
  }
}, 15000)

it('keeps exact wording first and requires every concept when matching word forms', async () => {
  const { db, dispose } = await fixture()
  try {
    const { files, publish, find, scope, search } = await keywordFixture(db)
    await publish(files.exact.id, {
      description: 'A sleeping cat',
      keywords: { en: ['napping'], 'zh-TW': [], 'zh-CN': [], ja: [] },
    })
    await publish(files.translated.id, {
      description: 'Resting',
      keywords: {
        en: ['nap', 'head pat'],
        'zh-TW': ['\u9ec3\u8272\u5e3d\u5b50', '\u4f01\u9d5d', '\u8b1d\u8b1d'],
        'zh-CN': ['\u9ec4\u8272\u5e3d\u5b50', '\u8c22\u8c22'],
        ja: ['\u663c\u5bdd'],
      },
    })
    await publish(files.partial.id, {
      description: 'A snapshot of a hat',
      tags: ['snap', 'pat', 'cheer', '\u9ec3\u8272\u80cc\u5305', '\u7d05\u5e3d\u5b50'],
    })
    await publish(files.legacy.id, {
      description: 'A cat and a penguin with two cups',
      tags: ['pat', 'new', 'thin', '\u624b\u6d17\u3044', '\u7d05\u8272\u8336\u676f'],
    })

    expect(await find('napping')).toEqual(['exact', 'translated'])
    expect(await find('napping', 1, 1)).toEqual(['translated'])
    expect(await find('nap')).toEqual(['translated', 'exact'])
    expect(await find('head pats')).toEqual(['translated'])
    expect(await find('nap head pat')).toEqual(['translated'])
    expect(await find('penguin patting a cat')).toEqual([])
    expect(await find('two penguins')).toEqual([])
    expect(await find('napping rain')).toEqual([])
    for (const term of [
      'news',
      'thing',
      'cheers',
      'nap(s)',
      'nap|pat',
      '\u304a\u624b\u6d17\u3044',
      '\u7d05\u8336\u676f',
    ])
      expect(await find(term)).toEqual([])
    for (const term of [
      '\u9ec3\u5e3d\u5b50',
      '\u9ec4\u5e3d\u5b50',
      '\u9ec3\u8272\u5e3d\u5b50',
      '\u4f01\u9d5d\u7684\u9ec3\u8272\u5e3d\u5b50',
      '\u8b1d\u8b1d\u4f60',
      '\u8c22\u8c22\u60a8',
      '\u304a\u663c\u5bdd',
    ]) {
      expect(await find(term)).toEqual(['translated'])
      expect(await search(2, [scope.id], term, 0, 8)).toEqual([])
    }
  } finally {
    await dispose()
  }
}, 15000)

it('requires all unspaced components and ranks a full phrase above separate keywords', async () => {
  const { db, dispose } = await fixture()
  try {
    const { files, publish, find } = await keywordFixture(db)
    const keywords = {
      en: ['rice ball', 'dance'],
      'zh-TW': ['\u98ef\u7cf0', '\u8df3\u821e'],
      'zh-CN': ['\u996d\u56e2', '\u8df3\u821e'],
      ja: ['\u304a\u306b\u304e\u308a', '\u30c0\u30f3\u30b9'],
    }
    await publish(files.translated.id, { keywords })
    await publish(files.partial.id, { tags: ['dance', 'rice ball'] })
    await publish(files.exact.id, { text: 'rice ball dance' })
    await publish(files.legacy.id, { tags: ['dance', '\u8df3\u821e', '\u30c0\u30f3\u30b9'] })
    for (const terms of [keywords['zh-TW'], keywords['zh-CN'], keywords.ja]) {
      expect(await find(terms.join(''))).toEqual(['translated'])
      expect(await find(terms.join(' '))).toEqual(['translated'])
    }
    expect(await find('rice ball dance')).toEqual(['exact', 'translated', 'partial'])
    expect(await find('rice ball dance', 1, 1)).toEqual(['translated'])
    expect(await find('rice ball cry')).toEqual([])
    await publish(files.partial.id, { tags: ['\u665a', '\u5b89'] })
    expect(await find('\u665a\u5b89')).toEqual([])
  } finally {
    await dispose()
  }
}, 15000)

it('accepts a linked species in multilingual action searches and honors manual exclusions', async () => {
  const { db, dispose } = await fixture()
  try {
    const { store, scope, files, publish, find, search } = await keywordFixture(db)
    const [pen, other] = await store
      .insert(characters)
      .values([
        { name: 'Pen-chan', species: 'Penguin' },
        { name: 'Chick', species: 'penguin' },
      ])
      .returning()
    await store.insert(stickerCharacters).values([
      { characterId: pen.id, stickerId: files.translated.id, inferred: true },
      { characterId: pen.id, stickerId: files.partial.id, inferred: true, manual: 'exclude' },
      { characterId: other.id, stickerId: files.legacy.id, manual: 'include' },
    ])
    const tags = ['drums', '\u6253\u9f13', '\u30c9\u30e9\u30e0']
    for (const file of [files.partial, files.translated, files.exact])
      await publish(file.id, { tags })
    for (const term of [
      'penguin drums',
      '\u4f01\u9d5d\u6253\u9f13',
      '\u4f01\u9e45\u5728\u6253\u9f13',
      '\u30da\u30f3\u30ae\u30f3\u306e\u30c9\u30e9\u30e0',
    ]) {
      expect(await find(term)).toEqual(['translated'])
      expect(await search(2, [scope.id], term, 0, 8)).toEqual([])
    }
    expect((await find('penguin')).sort()).toEqual(['legacy', 'translated'])
    expect(await find('Pen-chan')).toEqual(['translated'])
  } finally {
    await dispose()
  }
}, 15000)
