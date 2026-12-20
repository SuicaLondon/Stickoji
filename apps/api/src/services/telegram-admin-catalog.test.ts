import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { AdminMenu, CatalogAction } from '../contracts/telegram-admin.js'
import { auditActor, RevokedGrant } from '../platform/audit-actor.js'
import { databaseError, orm } from '../platform/db.js'
import {
  administrators,
  characters,
  collectionCharacters,
  collectionSets,
  collectionSubscriptions,
  collections,
  jobs,
  overrides,
  revisions,
  setStickers,
  stickerSets,
  stickers,
  telegramStickerFiles,
} from '../platform/schema.js'
import { createAuditRepository } from '../repositories/audit-store.js'
import { createLibraryRepository } from '../repositories/library-store.js'
import { dockerFixture } from '../testing/docker-fixture.js'
import { testDatabase } from '../testing/test-db.js'
import { createAdminAnalysis, isAnalysisAction } from './telegram-admin-analysis.js'
import { createAdminCatalog } from './telegram-admin-catalog.js'

async function setup() {
  if (process.env.DOCKER_TEST === '1') return dockerFixture('admin_catalog_')
  const db = await testDatabase()
  return { db, dispose: () => db.end() }
}

let fixture: Awaited<ReturnType<typeof setup>>
beforeEach(async () => {
  fixture = await setup()
}, 20000)
afterEach(async () => fixture.dispose())

function next(menu: AdminMenu, text: string | RegExp) {
  const item = menu.rows
    .flat()
    .find((button) => (typeof text === 'string' ? button.text === text : text.test(button.text)))
  if (!item || isAnalysisAction(item.action)) throw new Error('Missing catalog button ' + text)
  return item.action
}

async function seed() {
  const { db } = fixture
  const store = orm(db)
  const [admin] = await store.insert(administrators).values({ telegram_user_id: 12n }).returning()
  const grant = { userId: '12', grantId: admin.grant_id }
  const [set] = await store.insert(stickerSets).values({ name: 'Birds' }).returning()
  const [sticker] = await store
    .insert(stickers)
    .values({ digest: 'bird', format: 'webp', moving: false })
    .returning()
  await store.insert(setStickers).values({ set_id: set.id, sticker_id: sticker.id })
  await store
    .insert(telegramStickerFiles)
    .values({ file_id: 'preview', file_unique_id: 'unique', sticker_id: sticker.id })
  const catalog = createAdminCatalog(db)
  const run = (action: CatalogAction) =>
    auditActor.run({ source: 'telegram', userId: grant.userId, displayName: null }, () =>
      catalog(action, grant),
    )
  const tap = (menu: AdminMenu, label: string | RegExp) => run(next(menu, label))
  return { store, set, sticker, run, tap }
}

it('paginates the entire library and offers previews without queuing analysis', async () => {
  const { store, run, tap, set, sticker } = await seed()
  const names = Array.from({ length: 7 }, (_, i) => ({ name: 'Group ' + i }))
  await store.insert(collections).values(names)
  await store.insert(stickerSets).values(names)
  await store
    .insert(stickers)
    .values(names.map(({ name }) => ({ digest: name, format: 'png', moving: false })))
  const home = await run({ kind: 'home' })
  expect(home.text).toContain('/newcollection NAME')
  for (const label of ['Collections', 'Sticker sets', 'All stickers']) {
    const first = await tap(home, label)
    const second = await tap(first, 'Next ›')
    expect(second.text).toContain('Page 2')
    const previous = await tap(second, '‹ Previous')
    expect(previous.rows.flat().map((row) => row.text)).toEqual(
      first.rows.flat().map((row) => row.text),
    )
    expect(second.rows.flat().some((row) => row.text === 'Next ›')).toBe(false)
  }
  const sets = await tap(home, 'Sticker sets')
  const details = await tap(sets, 'Unlinked · Birds')
  expect(details.rows.flat().map((b) => b.action)).toContainEqual({
    origin: next(sets, 'Unlinked · Birds'),
    kind: 'analyze',
    type: 'set',
    id: set.id,
    reanalyze: true,
  })
  const grid = await tap(details, 'Browse stickers')
  const preview = await tap(grid, /^1\./)
  expect(preview.stickerFileId).toBe('preview')
  expect(preview.rows.flat().map((b) => b.action)).toContainEqual({
    origin: next(grid, /^1\./),
    kind: 'analyze',
    type: 'sticker',
    id: sticker.id,
    reanalyze: false,
  })
  expect(await store.select().from(jobs)).toEqual([])
})

it('returns to the same page and collection after browsing, picking, analysis or review', async () => {
  const { store, run, tap } = await seed()
  const names = Array.from({ length: 6 }, (_, i) => ({ name: 'A' + i }))
  await store.insert(stickerSets).values(names)
  await store.insert(collections).values([...names, { name: 'Bird fans' }])
  const page = await run({ kind: 'collections', page: 1 })
  const collection = await tap(page, 'Bird fans')
  const warning = await tap(collection, 'Delete collection')
  expect(await tap(await tap(warning, 'Continue to final confirmation'), 'Cancel')).toEqual(
    collection,
  )
  const sets = await tap(await tap(collection, 'Manage sets'), 'Next ›')
  const set = await tap(sets, 'Birds')
  const stickers = await tap(set, 'Browse stickers')
  const detail = await tap(stickers, /^1\./)
  expect(await tap(await tap(stickers, 'Back'), 'Back')).toEqual(sets)
  expect(await tap(await tap(sets, 'Back'), 'Back to collections')).toEqual(page)
  const picker = await tap(detail, 'Manage collections')
  expect(await tap(picker, 'Back')).toEqual(detail)
  const other = await tap(picker, 'A0')
  expect(await tap(other, 'Manage collections')).toEqual(picker)
  const analysis = createAdminAnalysis(fixture.db, {
    hosted: false,
    async deliver() {
      throw new Error('Previewing must never queue jobs.')
    },
  })
  async function preview(menu: AdminMenu, label: string) {
    const action = menu.rows.flat().find((button) => button.text === label)?.action
    if (!action || !isAnalysisAction(action)) throw new Error('Missing ' + label)
    return analysis(action)
  }
  expect(await tap(await preview(detail, 'Analyze'), 'Back to sticker')).toEqual(detail)
  expect(await tap(await preview(set, 'Pending reviews'), 'Back to set')).toEqual(set)
  expect(await store.select().from(jobs)).toEqual([])
})

it('rejects names already used by a dashboard collection in Telegram search', async () => {
  const { store, run } = await seed()
  const library = createLibraryRepository(fixture.db)
  await library.createCollection('Snow   Days')
  const duplicate = run({ kind: 'new', name: 'ＳＮＯＷ days' })
  await expect(duplicate.catch(databaseError)).resolves.toBe('duplicate')
  await run({ kind: 'new', name: 'Snow' })
  expect(await store.select().from(collections).orderBy(collections.name)).toMatchObject([
    { name: 'Snow' },
    { name: 'Snow   Days' },
  ])
})

it.runIf(process.env.DOCKER_TEST === '1')(
  'allows only one concurrent creation of a Telegram search prefix',
  async () => {
    const { store, run } = await seed()
    const library = createLibraryRepository(fixture.db)
    const results = await Promise.allSettled([
      library.createCollection('Winter Cats'),
      run({ kind: 'new', name: 'winter  cats' }),
    ])
    const failed = results.filter((result) => result.status === 'rejected')
    expect(failed).toHaveLength(1)
    expect(databaseError(failed[0].reason)).toBe('duplicate')
    expect(await store.select().from(collections)).toHaveLength(1)
  },
)

it('links an unassigned set and changes only the selected collection’s sticker rules', async () => {
  const { store, sticker, run, tap } = await seed()
  expect((await run({ kind: 'new', name: ' '.repeat(8) })).text).toContain('/newcollection')
  expect((await run({ kind: 'new', name: 'x'.repeat(101) })).text).toContain('/newcollection')
  const first = await run({ kind: 'new', name: ' A ' })
  const second = await run({ kind: 'new', name: 'B' })
  const [a, b] = await store.select().from(collections).orderBy(collections.name)
  const library = createLibraryRepository(fixture.db)
  const linked = await tap(await tap(await tap(first, 'Manage sets'), 'Birds'), 'Link set')
  const other = await tap(await tap(linked, 'Manage collections'), 'B')
  const both = await tap(other, 'Link set')
  expect(await library.listEligibleStickerIds([a.id, b.id])).toEqual([sticker.id])
  const preview = await tap(await tap(second, 'Browse stickers'), /^1\./)
  const excluded = await tap(preview, 'Exclude')
  expect(await library.listEligibleStickerIds([b.id])).toEqual([])
  expect(await library.listEligibleStickerIds([a.id, b.id])).toEqual([sticker.id])
  await tap(both, 'Unlink set')
  expect(excluded.text).toContain('exclude')
  const hidden = await tap(await tap(second, 'Add or exclude any sticker'), /^1\./)
  expect(hidden.text).toContain('exclude')
  const direct = await tap(hidden, 'Include')
  expect(await library.listEligibleStickerIds([b.id])).toEqual([sticker.id])
  const cleared = await tap(direct, 'Default')
  expect(await library.listEligibleStickerIds([b.id])).toEqual([])
  expect((await tap(cleared, 'Manage collections')).rows.flat().map((b) => b.text)).toEqual(
    expect.arrayContaining(['✓ A', 'B']),
  )
  const { items } = await createAuditRepository(fixture.db).list({ targetId: b.id, limit: 10 })
  expect(items).toHaveLength(6)
  expect(items.every((item) => item.actorId === '12' && item.source === 'telegram')).toBe(true)
})

it('requires both confirmations, rechecks impact and preserves shared records and history', async () => {
  const { store, run, tap, sticker, set } = await seed()
  const [a, b] = await store
    .insert(collections)
    .values([{ name: 'A' }, { name: 'B' }])
    .returning()
  await store
    .insert(collectionSets)
    .values([a, b].map((c) => ({ collection_id: c.id, set_id: set.id })))
  await store
    .insert(overrides)
    .values({ collection_id: a.id, sticker_id: sticker.id, mode: 'include' })
  const [character] = await store.insert(characters).values({ name: 'Pip' }).returning()
  await store.insert(collectionCharacters).values({ collectionId: a.id, characterId: character.id })
  const [revision] = await store
    .insert(revisions)
    .values({
      sticker_id: sticker.id,
      model: 'test',
      prompt_version: 'test',
      embedding_model: 'test',
      embedding: Array(256).fill(1),
      data: {
        description: 'Bird',
        text: 'Hello' + 'x'.repeat(34) + '🦆' + 'y'.repeat(1458) + '🦆',
        actions: [],
        emotions: [],
        intent: [],
        motion: null,
        characters: [],
        tags: [],
      },
    })
    .returning()
  await store
    .update(stickers)
    .set({ active_revision: revision.id })
    .where(eq(stickers.id, sticker.id))
  const list = await run({ kind: 'stickers' })
  expect(list.rows[0][0].text).toContain('🦆')
  const item = await run({ kind: 'sticker', id: sticker.id })
  expect(item.text).not.toMatch(/[\uD800-\uDFFF]/u)
  const summary = await tap(await run({ kind: 'collection', id: a.id }), 'Delete collection')
  expect(summary.text).toContain('1/2')
  expect(summary.text).toContain('No saved collection context.')
  expect((await tap(summary, 'Cancel')).text).toContain('Collection · A')
  const final = await tap(summary, 'Continue to final confirmation')
  expect(final.text).toContain('2/2')
  expect(await store.select().from(collections)).toHaveLength(2)
  await store
    .insert(collectionSubscriptions)
    .values([a, b].map((c) => ({ collection_id: c.id, telegram_user_id: 55n })))
  const blocked = await tap(final, 'Delete permanently')
  expect(blocked.text).toContain('Nothing was deleted')
  const updated = await tap(await tap(blocked, 'Review collection'), 'Delete collection')
  expect(updated.text).toContain('Subscriptions · 1')
  const confirmed = await tap(updated, 'Continue to final confirmation')
  expect((await tap(confirmed, 'Delete permanently')).text).toContain('Deleted')
  expect(await store.select().from(collections)).toEqual([b])
  expect(await store.select().from(collectionSubscriptions)).toMatchObject([
    { collection_id: b.id },
  ])
  expect(await store.select().from(collectionSets)).toEqual([
    { collection_id: b.id, set_id: set.id },
  ])
  expect(await store.select().from(overrides)).toEqual([])
  expect(await store.select().from(collectionCharacters)).toEqual([])
  expect(await store.select().from(characters)).toEqual([character])
  expect((await run({ kind: 'sticker', id: sticker.id })).text).toContain('Hello')
  expect(await createLibraryRepository(fixture.db).listEligibleStickerIds([b.id])).toEqual([
    sticker.id,
  ])
  const { items } = await createAuditRepository(fixture.db).list({ targetId: a.id, limit: 10 })
  expect(items).toMatchObject([
    {
      action: 'collection.delete',
      actorId: '12',
      changes: {
        sets: 1,
        stickers: 1,
        rules: 1,
        subscriptions: 1,
        characters: 1,
        hasContext: false,
      },
    },
  ])
})

it('invalidates deletion after a context edit or an equal-count replacement of links', async () => {
  const { store, run, tap, sticker, set } = await seed()
  const [collection] = await store
    .insert(collections)
    .values({ name: 'A', context: 'Initial note' })
    .returning()
  const { id } = collection
  const [replacement] = await store.insert(stickerSets).values({ name: 'More birds' }).returning()
  await store.insert(setStickers).values({ set_id: replacement.id, sticker_id: sticker.id })
  await store.insert(collectionSets).values({ collection_id: id, set_id: set.id })
  await store
    .insert(collectionSubscriptions)
    .values({ collection_id: id, telegram_user_id: 987654321123n })

  async function confirm() {
    const preview = await run({ kind: 'delete', id })
    expect(preview.text).toContain('Saved collection context will be deleted.')
    const final = await tap(preview, 'Continue to final confirmation')
    expect(final.text).toContain('Saved collection context will be deleted.')
    expect(JSON.stringify(final)).not.toMatch(/987654321123|Initial note|Changed note/)
    return final
  }
  const beforeEdit = await confirm()
  await store.update(collections).set({ context: 'Changed note' }).where(eq(collections.id, id))
  expect((await tap(beforeEdit, 'Delete permanently')).text).toContain('Nothing was deleted')

  const beforeSetSwap = await confirm()
  await store
    .update(collectionSets)
    .set({ set_id: replacement.id })
    .where(eq(collectionSets.collection_id, id))
  expect((await tap(beforeSetSwap, 'Delete permanently')).text).toContain('Nothing was deleted')

  const beforeSubscriberSwap = await confirm()
  await store
    .update(collectionSubscriptions)
    .set({ telegram_user_id: 987654321124n })
    .where(eq(collectionSubscriptions.collection_id, id))
  expect((await tap(beforeSubscriberSwap, 'Delete permanently')).text).toContain(
    'Nothing was deleted',
  )

  expect((await tap(await confirm(), 'Delete permanently')).text).toContain('Deleted')
  const { items } = await createAuditRepository(fixture.db).list({ targetId: id, limit: 10 })
  expect(items).toHaveLength(1)
  expect(items[0].changes).toEqual({
    sets: 1,
    stickers: 1,
    rules: 0,
    subscriptions: 1,
    characters: 0,
    hasContext: true,
  })
})

it('rejects stale grants in all write transactions even when the user was re-invited', async () => {
  const { store, run, tap, sticker } = await seed()
  const created = await run({ kind: 'new', name: 'A' })
  const set = await tap(await tap(created, 'Manage sets'), 'Birds')
  const preview = await tap(
    await tap(await run({ kind: 'sticker', id: sticker.id }), 'Manage collections'),
    'A',
  )
  const final = await tap(await tap(created, 'Delete collection'), 'Continue to final confirmation')
  await store.delete(administrators)
  await store.insert(administrators).values({ telegram_user_id: 12n })
  await expect(run({ kind: 'new', name: 'B' })).rejects.toThrow(RevokedGrant)
  await expect(tap(set, 'Link set')).rejects.toThrow(RevokedGrant)
  await expect(tap(preview, 'Include')).rejects.toThrow(RevokedGrant)
  await expect(tap(final, 'Delete permanently')).rejects.toThrow(RevokedGrant)
  expect(await store.select().from(collections)).toMatchObject([{ name: 'A' }])
  expect(await store.select().from(collectionSets)).toEqual([])
  expect(await store.select().from(overrides)).toEqual([])
})
