import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { acceptCandidate } from '../testing/accept-candidate.js'
import { createRuntime } from '../bootstrap.js'
import { createAssets } from '../catalog/assets.js'
import type { Provider } from '../contracts/inference.js'
import { orm } from '../platform/db.js'
import { collectionSubscriptions, telegramStickerFiles } from '../platform/schema.js'
import { createAuditRepository } from '../repositories/audit-store.js'
import { createTelegramSearchRepository } from '../repositories/telegram-search-store.js'
import { dockerFixture } from '../testing/docker-fixture.js'
import { seedLegacyCatalog } from '../testing/legacy-catalog.js'
import { testDatabase } from '../testing/test-db.js'

async function setup() {
  if (process.env.DOCKER_TEST === '1') return dockerFixture('characters_')
  const db = await testDatabase()
  return { db, dispose: () => db.end() }
}
let fixture: Awaited<ReturnType<typeof setup>>
let directory: string
beforeEach(async () => {
  fixture = await setup()
  directory = await mkdtemp(join(tmpdir(), 'stickoji-characters-'))
}, 20000)
afterEach(async () => {
  await fixture.dispose()
  await rm(directory, { recursive: true, force: true })
})

async function catalog() {
  const { db } = fixture
  const assets = createAssets(directory)
  const originals = await Promise.all(
    ['red', 'blue', 'yellow'].map((background) =>
      sharp({ create: { width: 20, height: 20, channels: 3, background } })
        .png()
        .toBuffer(),
    ),
  )
  const {
    stickerIds: [first, second, ref],
    setId,
  } = await seedLegacyCatalog(db, assets, originals, { name: 'Birds' })
  const analyze = vi.fn<Provider['analyze']>(async (_, ctx) => ({
    value: {
      description: 'Two sleepy penguins',
      text: 'Nap',
      characters: ['Pip', 'Penguin'],
      characterIds: [ctx?.candidates?.[0].id ?? null, null],
      actions: ['sleep'],
      emotions: [],
      intent: [],
      tags: [],
      motion: null,
    },
    inputTokens: 100,
    outputTokens: 30,
  }))
  const draftCharacter = vi.fn<NonNullable<Provider['draftCharacter']>>(async () => ({
    value: {
      aliases: ['Pippy'],
      species: 'Penguin',
      description: 'A cartoon bird',
      visualFeatures: 'Yellow beak',
    },
    inputTokens: 100,
    outputTokens: 20,
  }))
  const decide = vi.fn<Provider['decide']>(async ({ history }) => {
    if (!history.length)
      return {
        value: {
          calls: [
            { mode: 'character', query: 'Pip' },
            { mode: 'description', query: 'sleep' },
          ],
          ids: [],
          clarification: null,
        },
      }
    return { value: { calls: [], ids: [second, first], clarification: null } }
  })
  const embed = vi.fn<Provider['embed']>(async () => ({
    value: Array(256).fill(1),
    inputTokens: 22,
  }))
  const { app, runNext } = createRuntime(db, assets, { analyze, embed, decide, draftCharacter })
  async function request(path: string, body?: unknown, status = 200) {
    const res = await app.request(
      path,
      body
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          }
        : {},
    )
    const data = await res.json()
    expect(res.status, JSON.stringify(data)).toBe(status)
    return data
  }
  const { id: collectionId } = await request('/collections', { name: 'Friends' })
  await request('/collections/set', { collectionId, setId, follow: true })
  return {
    request,
    setId,
    first,
    second,
    ref,
    collectionId,
    runNext,
    analyze,
    draftCharacter,
    embed,
    decide,
  }
}

it('retains per-sticker catalog decisions after deletion without saving free text', async () => {
  const { request, first, second, ref, collectionId, setId } = await catalog()
  const privateText = 'Private catalog text'
  const { id: characterId } = await request('/characters', { name: privateText })
  await request('/characters/update', { id: characterId, aliases: [privateText] })
  const { id: variantId } = await request('/characters/variants', {
    characterId,
    name: privateText,
    aliases: [],
    costume: true,
    visualFeatures: privateText,
    avatarStickerId: ref,
  })
  await request('/characters/stickers', {
    characterId,
    stickerIds: [first, second],
    mode: 'include',
    variantId,
  })
  await request('/collections/context', { id: collectionId, context: privateText })
  await request('/sets/context', { id: setId, context: privateText })
  await request('/collections/set', { collectionId, setId, follow: true })
  await request('/stickers/tags', { id: first, tags: [privateText] })
  await request('/characters/variants/delete', { id: variantId })
  await request('/characters/delete', { id: characterId })

  const { items } = await createAuditRepository(fixture.db).list({ limit: 100 })
  expect(JSON.stringify(items)).not.toContain(privateText)
  expect(items.map(({ action }) => action)).toEqual(
    expect.arrayContaining([
      'collection.create',
      'collection.context',
      'set.context',
      'sticker.tags',
      'character.create',
      'character.update',
      'variant.create',
    ]),
  )
  expect(items.filter((item) => item.action === 'character.assign')).toHaveLength(2)
  for (const targetId of [first, second]) {
    expect(items).toContainEqual(
      expect.objectContaining({
        action: 'character.assign',
        targetId,
        changes: { characterId, mode: 'include', variantId },
      }),
    )
  }
  expect(items).toContainEqual(
    expect.objectContaining({
      action: 'collection.membership',
      targetId: collectionId,
      outcome: 'skipped',
    }),
  )
  expect(items).toContainEqual(
    expect.objectContaining({
      action: 'variant.delete',
      targetId: variantId,
      changes: { characterId },
    }),
  )
  expect(items).toContainEqual(
    expect.objectContaining({ action: 'character.delete', targetId: characterId }),
  )
})

it('keeps candidates, solo reference stickers and actual appearances independent', async () => {
  const { request, first, second, ref, collectionId } = await catalog()
  const { id: other } = await request('/collections', { name: 'Winter' })
  const profile = {
    name: 'Pip',
    collectionIds: [collectionId],
    avatarStickerId: ref,
    referenceStickerIds: [ref],
  }
  const { id } = await request('/characters', profile)
  await request('/characters', { name: 'pip' }, 409)
  await request('/characters', { name: 'Missing', referenceStickerIds: [randomUUID()] }, 404)
  await request(
    '/characters/update',
    { id, description: 'Updated', collectionIds: [randomUUID()] },
    404,
  )
  expect(await request('/characters')).toMatchObject([{ ...profile, description: '' }])
  expect(await request('/characters/bindings')).toEqual([])
  await request('/characters/collection', { characterId: id, collectionId: other, linked: true })
  expect((await request('/characters'))[0].collectionIds).toHaveLength(2)
  const assignment = { characterId: id, stickerIds: [first, second] }
  await request('/characters/stickers', { ...assignment, mode: 'include' })
  await request('/characters/collection', { characterId: id, collectionId, linked: false })
  expect(await request('/characters/bindings')).toHaveLength(2)
  await request('/characters/stickers', { ...assignment, mode: 'exclude' })
  expect(await request('/characters/bindings')).toMatchObject([
    { linked: false },
    { linked: false },
  ])
  await request('/characters/stickers', { ...assignment, mode: 'inherit' })
  expect(await request('/characters/bindings')).toEqual([])
  await request('/characters/delete', { id })
  expect(await request('/characters')).toEqual([])
  expect(await request('/stickers')).toHaveLength(3)
  expect(await request('/jobs')).toEqual([])
})

it('publishes matches only after embedding, preserves manual decisions and queues no work on edit', async () => {
  const { request, first, ref, collectionId, runNext, analyze, embed } = await catalog()
  const { id: excluded } = await request('/collections', { name: 'Other' })
  await request('/collections/sticker', {
    collectionId: excluded,
    stickerId: first,
    mode: 'exclude',
  })
  const { id } = await request('/characters', {
    name: 'Pip',
    collectionIds: [collectionId],
    referenceStickerIds: [ref],
  })
  const { id: other } = await request('/characters', { name: 'Bird', collectionIds: [excluded] })
  await request('/stickers/analyze', { id: first })
  await runNext()
  expect(analyze.mock.calls[0][1]).not.toHaveProperty('references')
  expect(analyze.mock.calls[0][1]?.candidates?.map((c) => c.name)).toEqual(['Pip'])
  expect(await request('/characters/bindings')).toEqual([])
  await runNext()
  expect(embed.mock.calls[0][0]).not.toContain(id)
  expect(await request('/characters/bindings')).toEqual([
    { characterId: id, stickerId: first, inferred: true, manual: null, linked: true },
  ])
  const [unknown] = await request('/characters/unidentified')
  expect(unknown).toMatchObject({ stickerId: first, subjects: ['Penguin'] })
  await request('/characters/review', { stickerId: first, revisionId: unknown.revisionId })
  expect(await request('/characters/unidentified')).toEqual([])
  // A stale dashboard cannot opt back into sending character photos.
  const scope = { type: 'sticker', id: first, reanalyze: true, useCharacterImages: true }
  const preview = await request('/analysis/preview', scope)
  await request('/analysis/confirm', {
    ...scope,
    stickerIds: preview.stickerIds,
    revisionIds: preview.revisionIds,
  })
  await runNext()
  expect(analyze.mock.calls[1][1]).not.toHaveProperty('references')
  expect(analyze.mock.calls[1][1]?.candidates).toMatchObject([{ id, name: 'Pip' }])
  await request('/characters/stickers', { characterId: id, stickerIds: [first], mode: 'exclude' })
  await request('/characters/stickers', {
    characterId: other,
    stickerIds: [first],
    mode: 'include',
  })
  await acceptCandidate(request, first)
  await runNext()
  await request('/characters/review', { stickerId: first, revisionId: unknown.revisionId }, 409)
  expect(await request('/characters/bindings')).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ characterId: id, linked: false, manual: 'exclude' }),
      expect.objectContaining({ characterId: other, linked: true, manual: 'include' }),
    ]),
  )
  expect(await request('/stickers/history', { id: first })).toHaveLength(2)
  expect(await runNext()).toBe(false)
})

it('reserves catalog budget for an explicit AI draft without writing a profile', async () => {
  const { request, ref, draftCharacter, collectionId } = await catalog()
  const input = { name: 'Pip', collectionIds: [collectionId] }
  await request('/characters/draft', { ...input, referenceStickerIds: [ref], confirmed: true }, 400)
  await request('/characters/draft/preview', { name: 'Pip', collectionIds: [randomUUID()] }, 404)
  await request('/characters/draft/preview', { name: 'Pip' })
  expect(await request('/characters/draft/preview', input)).toEqual({ estimatedMicros: 4800 })
  await request('/characters/draft', input, 400)
  await request('/settings', { budget: 4800 })
  const confirmed = { ...input, confirmed: true }
  expect(await request('/characters/draft', confirmed)).toMatchObject({
    draft: { species: 'Penguin' },
    costMicros: 20,
  })
  await request('/characters/draft', confirmed, 409)
  expect(draftCharacter).toHaveBeenCalledTimes(1)
  expect(draftCharacter).toHaveBeenCalledWith('Pip', [{ name: 'Friends', context: '' }])
  expect(await request('/characters')).toEqual([])
  await request('/settings', { budget: 10000 })
  draftCharacter.mockRejectedValueOnce(new Error('sensitive input'))
  await request('/characters/draft', confirmed, 502)
  const { held } = await request('/usage')
  expect(held).toMatchObject([{ job_id: null, reserved: 4800 }])
  const { items } = await createAuditRepository(fixture.db).list({ limit: 20 })
  const drafts = items.filter((event) => event.action.startsWith('character.draft'))
  expect(drafts).toMatchObject([
    {
      action: 'character.draft',
      outcome: 'failed',
      targetId: held[0].id,
      changes: { chargeOutcome: 'uncertain' },
    },
    { action: 'character.draft.reserve', targetId: held[0].id },
    { action: 'character.draft', outcome: 'failed', targetId: null, changes: { reason: 'budget' } },
    { action: 'character.draft', outcome: 'success', changes: { cost: 20 } },
    { action: 'character.draft.reserve', targetId: drafts[3].targetId },
  ])
  expect(JSON.stringify(drafts)).not.toMatch(/sensitive input|Pip|Penguin/)
  await request('/usage/reconcile', { id: held[0].id, cost: 0 })
  expect((await request('/usage')).held).toEqual([])
})

it('uses exact aliases and bindings before ranking across search tools and Telegram subscriptions', async () => {
  const { request, first, second, collectionId, runNext, decide, analyze } = await catalog()
  const { id } = await request('/characters', { name: 'Pip', aliases: ['Little Bird'] })
  const search = { collections: [collectionId], query: 'little bird', mode: 'description' }
  await request('/characters/stickers', { characterId: id, stickerIds: [first], mode: 'include' })
  expect((await request('/search', search)).panels[0].results).toMatchObject([{ id: first }])
  for (const sticker of [first, second]) {
    await request('/stickers/analyze', { id: sticker })
    await runNext()
    await runNext()
  }
  expect(analyze).toHaveBeenCalledTimes(2)
  const { panels } = await request('/search', { ...search, mode: 'compare', query: 'Pip sleep' })
  for (const panel of panels)
    expect(panel.results.every((s: { id: string }) => s.id === first)).toBe(true)
  expect(panels[1].results).toMatchObject([{ id: first }])
  expect(panels[3].results).toMatchObject([{ id: first }])
  expect(panels[3].tools[0]).toMatchObject({ mode: 'character', count: 1 })
  expect(decide.mock.calls[0][0].characters).toMatchObject([{ name: 'Pip' }])
  const store = orm(fixture.db)
  await store
    .insert(collectionSubscriptions)
    .values({ collection_id: collectionId, telegram_user_id: 1n })
  await store.insert(telegramStickerFiles).values(
    [first, second].map((sticker_id) => ({
      sticker_id,
      file_id: sticker_id,
      file_unique_id: sticker_id,
    })),
  )
  const telegram = createTelegramSearchRepository(fixture.db)
  expect(await telegram.characterCollections(id)).toEqual([])
  await request('/characters/collection', { characterId: id, collectionId, linked: true })
  expect(await telegram.characterCollections(id)).toEqual([collectionId])
  expect(await telegram.search(1, [collectionId], 'Little Bird sleep', 0, 8)).toMatchObject([
    { id: first },
  ])
  expect(await telegram.search(2, [collectionId], 'Pip', 0, 8)).toEqual([])
  await request('/characters/update', { id, aliases: ['Snowbird'] })
  expect(await telegram.search(1, [collectionId], 'Snowbird', 0, 8)).toMatchObject([{ id: first }])
  await request('/characters/stickers', { characterId: id, stickerIds: [first], mode: 'exclude' })
  expect(await telegram.search(1, [collectionId], 'Pip', 0, 8)).toEqual([])
  expect((await request('/search', { ...search, query: 'Pip sleep' })).panels[0].results).toEqual(
    [],
  )
})

it('scopes variants to their owner, keeps manual corrections and removes only the appearance', async () => {
  const { request, first, second, ref, collectionId, runNext, analyze, embed } = await catalog()
  const { id: characterId } = await request('/characters', {
    name: 'Pip',
    collectionIds: [collectionId],
  })
  const { id: other } = await request('/characters', { name: 'Cat' })
  const variant = {
    characterId,
    name: 'Tabby suit',
    aliases: ['striped'],
    costume: true,
    visualFeatures: 'A pointed hood',
    avatarStickerId: ref,
  }
  const { id } = await request('/characters/variants', variant)
  await request('/characters/variants', { ...variant, name: 'TABBY SUIT' }, 409)
  await request('/characters/variants', { ...variant, id, characterId: other }, 404)
  const assign = { characterId, mode: 'include', stickerIds: [second] }
  await request('/characters/stickers', { ...assign, characterId: other, variantId: id }, 404)
  await request('/characters/stickers', assign)
  const value = {
    characters: ['Pip'],
    characterIds: [characterId],
    variantIds: [id],
    text: '',
    description: 'A bird',
    tags: [],
    actions: [],
    emotions: [],
    intent: [],
    motion: null,
  }
  analyze.mockResolvedValue({ value, inputTokens: 20, outputTokens: 20 })
  const search = async (query: string) => {
    const { panels } = await request('/search', {
      query,
      collections: [collectionId],
      mode: 'description',
    })
    return panels[0].results.map((r: { id: string }) => r.id).sort()
  }
  await request('/stickers/analyze', { id: first })
  await runNext()
  expect(analyze.mock.calls[0][1]?.candidates?.[0].variants).toMatchObject([{ id }])
  expect(await search('Pip striped')).toEqual([])
  await runNext()
  expect(embed.mock.calls[0][0]).not.toContain(id)
  expect(await search('Pip')).toEqual([first, second].sort())
  expect(await search('Pip striped')).toEqual([first])
  expect(await search('Pip cosplay')).toEqual([first])
  const store = orm(fixture.db)
  await store
    .insert(collectionSubscriptions)
    .values({ collection_id: collectionId, telegram_user_id: 1n })
  await store.insert(telegramStickerFiles).values(
    [first, second].map((sticker_id) => ({
      sticker_id,
      file_id: sticker_id,
      file_unique_id: sticker_id,
    })),
  )
  const [{ id: baseRevisionId }] = await request('/stickers/history', { id: first })
  const characters = [{ name: 'Cat', characterId: other, variantId: id }]
  await request(
    '/stickers/reviews/edit',
    { stickerId: first, baseRevisionId, edits: { characters } },
    400,
  )
  const telegram = createTelegramSearchRepository(fixture.db)
  expect(await telegram.search(1, [collectionId], 'Pip striped', 0, 8)).toMatchObject([
    { id: first },
  ])
  expect(await telegram.search(2, [collectionId], 'Pip striped', 0, 8)).toEqual([])
  const { panels } = await request('/search', {
    collections: [collectionId],
    query: 'striped',
    mode: 'agent',
    characterIds: [characterId],
  })
  expect(panels[0].results).toMatchObject([{ id: first }])
  await request('/characters/stickers', { ...assign, variantId: id })
  await request('/characters/stickers', { ...assign, stickerIds: [first], variantId: null })
  await request('/stickers/analyze', { id: first, reanalyze: true })
  await runNext()
  await acceptCandidate(request, first)
  await runNext()
  expect(await search('Pip striped')).toEqual([second])
  await request('/characters/stickers', { ...assign, stickerIds: [first], mode: 'inherit' })
  expect(await search('Pip striped')).toEqual([first, second].sort())
  await request('/characters/variants', { ...variant, id, aliases: ['fancy'] })
  expect(await search('Pip fancy')).toEqual([first, second].sort())
  await request('/characters/variants/delete', { id })
  expect(await search('Pip')).toEqual([first, second].sort())
  expect(await search('Pip fancy')).toEqual([])
  expect(await runNext()).toBe(false)
})
