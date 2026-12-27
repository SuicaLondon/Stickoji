import { createHash, randomUUID } from 'node:crypto'
import { analysisEstimate } from '../../../shared/analysis-cost.js'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { eq } from 'drizzle-orm'
import type { Pool } from 'pg'
import sharp from 'sharp'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createRuntime } from '../bootstrap.js'
import { createAssets } from '../catalog/assets.js'
import type { Provider } from '../contracts/inference.js'
import { orm } from '../platform/db.js'
import { administrators } from '../platform/schema.js'
import type { createTelegramClient, TelegramStickerSet } from '../platform/telegram/client.js'
import { createContextRepository } from '../repositories/context-store.js'
import { createImportRepository } from '../repositories/import-store.js'
import { createTelegramImportService } from '../services/telegram-imports.js'
import { dockerFixture } from '../testing/docker-fixture.js'
import { seedLegacyCatalog } from '../testing/legacy-catalog.js'
import { testDatabase } from '../testing/test-db.js'

const setName = 'winter_fixture_by_example_bot'
const link = `https://t.me/addstickers/${setName}`
const previewPath = '/imports/telegram/preview'
const confirmPath = '/imports/telegram/confirm'

let db: Pool
let dispose: (() => Promise<void>) | undefined
let directory: string | undefined

beforeEach(async () => {
  if (process.env.DOCKER_TEST === '1') {
    const fixture = await dockerFixture('telegram_')
    db = fixture.db
    dispose = fixture.dispose
  } else {
    db = await testDatabase()
    dispose = () => db.end()
  }
  directory = await mkdtemp(join(tmpdir(), 'stickoji-telegram-'))
}, 20_000)

afterEach(async () => {
  try {
    await dispose?.()
  } finally {
    if (directory) await rm(directory, { recursive: true, force: true })
    dispose = undefined
    directory = undefined
  }
})

async function fixture(extraColors: string[] = []) {
  if (!directory) throw new Error('Missing asset fixture directory.')
  const images = new Map<string, Buffer>()
  const pack: TelegramStickerSet = {
    name: setName,
    title: 'Winter Nekopen Fixture',
    sticker_type: 'regular',
    stickers: [],
  }
  const colors = ['red', 'blue', 'green', 'yellow', 'black', ...extraColors]
  for (const [index, color] of colors.entries()) {
    const fileId = `fixture-file-${index}`
    const image = await sharp({ create: { width: 10, height: 10, channels: 3, background: color } })
      .webp({ lossless: true })
      .toBuffer()
    images.set(fileId, image)
    pack.stickers.push({
      file_id: fileId,
      file_unique_id: `fixture-unique-${index}`,
      is_animated: false,
      is_video: false,
    })
  }
  type TelegramClient = ReturnType<typeof createTelegramClient>
  const client = {
    getStickerSet: vi.fn<TelegramClient['getStickerSet']>(async () => pack),
    downloadSticker: vi.fn<TelegramClient['downloadSticker']>(async (fileId) => {
      const image = images.get(fileId)
      if (!image) throw new Error('Missing fixture sticker.')
      return image
    }),
  }
  const provider: Provider = { analyze: vi.fn(), embed: vi.fn(), decide: vi.fn() }
  const assets = createAssets(directory)
  const { app, runNext } = createRuntime(db, assets, provider, { client })
  async function request(path: string, data?: unknown, status = 200) {
    let init: RequestInit = {}
    if (data !== undefined) {
      init = {
        method: 'POST',
        body: JSON.stringify(data),
        headers: { 'Content-Type': 'application/json' },
      }
    }
    const response = await app.request(path, init)
    const body = await response.json()
    expect(response.status, JSON.stringify(body)).toBe(status)
    return body
  }
  return { app, request, provider, client, images, assets, pack, runNext }
}

it('serves previews and runs analysis after a restart without storing Telegram originals', async () => {
  const { request, provider, client, images, assets } = await fixture()
  const preview = await request(previewPath, { link })
  const digest = preview.samples[0].digest
  const path = `/assets/${digest}`
  const { app, runNext } = createRuntime(db, assets, provider, { client })
  client.downloadSticker.mockClear()
  const responses = await Promise.all([app.request(path), app.request(path)])
  expect(client.downloadSticker).toHaveBeenCalledTimes(1)
  for (const response of responses) {
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('private, max-age=86400, immutable')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(Buffer.from(await response.arrayBuffer())).toEqual(images.get('fixture-file-0'))
  }

  client.downloadSticker.mockClear()
  const imported = await request(confirmPath, { id: preview.id })
  expect(client.downloadSticker).toHaveBeenCalledTimes(images.size - preview.samples.length)
  expect(await readdir(directory!)).toEqual([])
  client.downloadSticker.mockClear()
  vi.mocked(provider.analyze).mockResolvedValue({
    value: {
      text: 'Hello',
      description: 'A waving cat',
      characters: [],
      actions: [],
      emotions: [],
      intent: [],
      tags: ['greeting'],
      motion: null,
    },
  })
  vi.mocked(provider.embed).mockResolvedValue({ value: Array(256).fill(1) })
  const id = imported.stickerIds[0]
  await request('/stickers/analyze', { id })
  expect(await runNext()).toBe(true)
  expect(await runNext()).toBe(true)
  expect(client.downloadSticker).toHaveBeenCalledTimes(1)
  expect(provider.analyze).toHaveBeenCalledTimes(1)
  const stickers = await request('/stickers')
  expect(stickers.find((row: { id: string }) => row.id === id).summary).toEqual({
    text: 'Hello',
    description: 'A waving cat',
    tags: ['greeting'],
  })
  expect(JSON.stringify(stickers)).not.toContain('fixture-file-')
  expect(await readdir(directory!)).toEqual([])
})

it('stops before inference when Telegram is unavailable and permits a manual retry', async () => {
  const { request, provider, client, runNext } = await fixture()
  const preview = await request(previewPath, { link })
  const imported = await request(confirmPath, { id: preview.id })
  const job = await request('/stickers/analyze', { id: imported.stickerIds[0] })
  const usage = await request('/usage')
  client.downloadSticker.mockRejectedValueOnce(new Error('Unavailable'))
  expect(await runNext()).toBe(true)
  expect(await request('/jobs')).toMatchObject([{ id: job.id, state: 'failed' }])
  expect(provider.analyze).not.toHaveBeenCalled()
  expect(provider.embed).not.toHaveBeenCalled()
  expect(await request('/usage')).toEqual(usage)
  expect(await request('/jobs/retry', { id: job.id, action: 'retry' })).toMatchObject({
    state: 'queued',
  })
})

it('rejects missing, unavailable or substituted media and allows a fresh retry', async () => {
  const { app, request, client } = await fixture()
  const preview = await request(previewPath, { link })
  await request(confirmPath, { id: preview.id })
  const path = `/assets/${preview.samples[0].digest}`
  client.downloadSticker.mockClear()
  const missing = await app.request('/assets/' + '0'.repeat(64))
  expect(missing.status).toBe(404)
  expect(missing.headers.get('cache-control')).toBe('no-store')
  expect(client.downloadSticker).not.toHaveBeenCalled()

  client.downloadSticker.mockRejectedValueOnce(new Error('private-token'))
  client.downloadSticker.mockResolvedValueOnce(Buffer.from('substituted bytes'))
  for (const url of [path, path + '/preview']) {
    const response = await app.request(url)
    expect(response.status).toBe(502)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.text()).not.toContain('private-token')
  }
  const retry = await app.request(path + '/preview')
  expect(retry.status).toBe(200)
  expect(retry.headers.get('cache-control')).toBe('private, max-age=86400, immutable')
  expect(client.downloadSticker).toHaveBeenCalledTimes(3)
})

it('previews sample originals, imports the pack once and follows it in a collection', async () => {
  const { app, request, provider, client, images } = await fixture()
  const preview = await request(previewPath, { link })
  expect(preview).toMatchObject({
    name: 'Winter Nekopen Fixture',
    stickerCount: images.size,
    alreadyImported: false,
    analysisEnabled: true,
  })
  expect(client.getStickerSet.mock.calls[0]?.[0]).toBe(setName)
  expect(preview.samples).toHaveLength(3)
  expect(client.downloadSticker).toHaveBeenCalledTimes(preview.samples.length)
  const sample = preview.samples[0]
  expect(sample).toMatchObject({ format: 'webp', moving: false })
  const imagePreview = await app.request(`/assets/${sample.digest}/preview`)
  expect(imagePreview.status).toBe(200)
  expect(imagePreview.headers.get('content-type')).toBe('image/png')

  expect(await request('/sets')).toEqual([])
  expect(await request('/stickers')).toEqual([])
  expect(await request('/jobs')).toEqual([])

  const imported = await request(confirmPath, { id: preview.id })
  expect(imported.queued).toBe(0)
  expect(imported.stickerIds).toHaveLength(images.size)
  expect(await request('/sets')).toMatchObject([
    {
      id: imported.setId,
      name: preview.name,
      stickers: expect.arrayContaining(imported.stickerIds),
    },
  ])
  const persisted = (await request('/stickers')) as {
    id: string
    digest: string
  }[]
  expect(persisted).toHaveLength(images.size)
  for (const content of images.values()) {
    const digest = createHash('sha256').update(content).digest('hex')
    const saved = persisted.find((sticker) => sticker.digest === digest)
    expect(saved).toBeDefined()
    const asset = await app.request(`/assets/${digest}`)
    expect(asset.status).toBe(200)
    expect(Buffer.from(await asset.arrayBuffer())).toEqual(content)
  }

  const collection = await request('/collections', { name: 'Telegram test collection' })
  await request('/collections/set', {
    collectionId: collection.id,
    setId: imported.setId,
    follow: true,
  })
  expect(await request('/scope', { collections: [collection.id] })).toMatchObject({
    stickerIds: expect.arrayContaining(imported.stickerIds),
  })

  const downloads = client.downloadSticker.mock.calls.length
  expect(await request(confirmPath, { id: preview.id })).toEqual(imported)
  expect(client.downloadSticker).toHaveBeenCalledTimes(downloads)
  const repeat = await request(previewPath, { link })
  expect(repeat.alreadyImported).toBe(true)
  expect(client.getStickerSet).toHaveBeenCalledTimes(1)
  expect(client.downloadSticker).toHaveBeenCalledTimes(downloads)
  const repeatedImport = await request(confirmPath, { id: repeat.id })
  expect(repeatedImport).toMatchObject({ setId: imported.setId, queued: 0 })
  expect([...repeatedImport.stickerIds].sort()).toEqual([...imported.stickerIds].sort())
  expect(await request('/sets')).toHaveLength(1)
  expect(await request('/stickers')).toHaveLength(images.size)

  expect(await request('/jobs')).toEqual([])
  expect(provider.analyze).not.toHaveBeenCalled()
})

it('reuses previews and starts the next download as soon as one of four finishes', async () => {
  const { request, client, images } = await fixture(['purple', 'orange', 'white'])
  const { id } = await request(previewPath, { link })
  const release: (() => void)[] = []
  client.downloadSticker.mockImplementation((fileId) => {
    return new Promise<Buffer>((resolve) => {
      release.push(() => resolve(images.get(fileId)!))
    })
  })

  const confirmation = request(confirmPath, { id })
  try {
    await vi.waitFor(() => expect(release).toHaveLength(4))
    release[1]()
    await vi.waitFor(() => expect(release).toHaveLength(5))
  } finally {
    client.downloadSticker.mockImplementation(async (fileId) => images.get(fileId)!)
    for (const finish of release) finish()
    await confirmation
  }
  expect(client.downloadSticker.mock.calls.map(([fileId]) => fileId)).toEqual([...images.keys()])
  expect((await confirmation).queued).toBe(0)
})

it('preserves a same-title local set and uses both set names for shared artwork', async () => {
  const { app, assets, request, images, pack, client } = await fixture()
  pack.title = '🐧'.repeat(40)
  const image = images.values().next().value
  if (!image) throw new Error('Missing fixture image.')
  const local = await seedLegacyCatalog(db, assets, [image], { name: pack.title })
  const path = '/assets/' + createHash('sha256').update(image).digest('hex')
  expect((await app.request(path)).status).toBe(200)
  expect(client.downloadSticker).not.toHaveBeenCalled()

  const preview = await request(previewPath, { link })
  const imported = await request(confirmPath, { id: preview.id })
  client.downloadSticker.mockRejectedValueOnce(new Error('Unavailable'))
  expect((await app.request(path)).status).toBe(502)
  const sets = (await request('/sets')) as { id: string; name: string }[]
  expect(sets).toHaveLength(2)
  expect(sets.find(({ id }) => id === local.setId)?.name).toBe(pack.title)
  const importedName = sets.find(({ id }) => id === imported.setId)?.name ?? ''
  expect(importedName).toMatch(new RegExp(`\\(${setName}\\)$`))
  expect(importedName.length).toBeLessThanOrEqual(100)
  expect(imported.stickerIds).toContain(local.stickerIds[0])

  const context = await createContextRepository(db).hints(local.stickerIds[0])
  expect(context.sets.map(({ id }) => id)).toEqual(
    expect.arrayContaining([local.setId, imported.setId]),
  )
  const collection = await request('/collections', { name: 'Local collection' })
  await request('/collections/set', {
    collectionId: collection.id,
    setId: local.setId,
    follow: true,
  })
  const job = await request('/stickers/analyze', { id: local.stickerIds[0] })
  expect(job.state).toBe('queued')
})

it('previews stickers by collection, set or sticker and queues only confirmed items', async () => {
  const { request, provider, images } = await fixture()
  const preview = await request(previewPath, { link })
  expect(preview.analysisEnabled).toBe(true)
  expect(await request('/jobs')).toEqual([])

  const imported = await request(confirmPath, { id: preview.id })
  expect(imported.queued).toBe(0)
  const set = { type: 'set', id: imported.setId }
  const sticker = { type: 'sticker', id: imported.stickerIds[0] }
  expect((await request('/analysis/preview', set)).stickerIds).toHaveLength(images.size)
  expect((await request('/analysis/preview', sticker)).stickerIds).toEqual([sticker.id])
  expect((await request('/analysis/preview', { ...set, reanalyze: true })).stickerIds).toEqual([])
  const collection = await request('/collections', { name: 'Approved' })
  const scope = { type: 'collection', id: collection.id }
  await request('/collections/context', { id: collection.id, context: 'Recurring cartoon cats.' })
  await request('/collections/set', {
    collectionId: collection.id,
    setId: imported.setId,
    follow: true,
  })
  expect(await request('/jobs')).toEqual([])
  const quoted = await request('/analysis/preview', scope)
  expect(quoted.estimatedMicros).toBe(images.size * analysisEstimate)
  expect(await request('/analysis/preview', set)).toEqual(quoted)
  expect(await request('/analysis/preview', sticker)).toEqual({
    stickerIds: [sticker.id],
    estimatedMicros: analysisEstimate,
  })
  expect((await createContextRepository(db).hints(sticker.id)).collections).toEqual([
    { name: 'Approved', context: 'Recurring cartoon cats.' },
  ])
  await request('/collections/sticker', {
    collectionId: collection.id,
    stickerId: sticker.id,
    mode: 'exclude',
  })
  expect(
    await request('/analysis/confirm', { ...scope, stickerIds: quoted.stickerIds }),
  ).toMatchObject({ queued: images.size - 1 })
  expect(await request('/analysis/confirm', { ...scope, stickerIds: quoted.stickerIds })).toEqual({
    stickerIds: [],
    queued: 0,
  })
  const jobs = await request('/jobs')
  expect(jobs).toHaveLength(images.size - 1)
  for (const stickerId of imported.stickerIds.filter((id: string) => id !== sticker.id)) {
    expect(jobs).toContainEqual(expect.objectContaining({ sticker_id: stickerId, state: 'queued' }))
  }
  expect(await request(confirmPath, { id: preview.id })).toEqual(imported)
  const repeat = await request(previewPath, { link })
  expect(await request(confirmPath, { id: repeat.id })).toMatchObject({
    setId: imported.setId,
    queued: 0,
  })
  expect(await request('/jobs')).toEqual(jobs)
  expect(provider.analyze).not.toHaveBeenCalled()
})

it('uses all effective collection notes without scheduling work on edits', async () => {
  const { request } = await fixture()
  const preview = await request(previewPath, { link })
  const { setId, stickerIds } = await request(confirmPath, { id: preview.id })
  const [stickerId] = stickerIds
  const expected = []
  for (let i = 0; i < 10; i++) {
    const name = 'Series ' + i
    const { id } = await request('/collections', { name })
    await request('/collections/set', { collectionId: id, setId, follow: true })
    if (i === 0) continue
    const context = 'Hint ' + i
    await request('/collections/context', { id, context })
    expected.push({ name, context })
  }
  expect((await createContextRepository(db).hints(stickerId)).collections).toEqual(expected)
  expect(await request('/jobs')).toEqual([])
  expect(
    (
      await request('/analysis/confirm', {
        type: 'sticker',
        id: stickerId,
        stickerIds: [stickerId],
      })
    ).queued,
  ).toBe(1)
  expect(
    (await request('/analysis/confirm', { type: 'set', id: setId, stickerIds: [stickerId] }))
      .queued,
  ).toBe(0)
})

it('imports a bot sticker set into its collection and reuses it on repeat', async () => {
  const { request, client, images } = await fixture()
  const { importIntoCollection } = createTelegramImportService(createImportRepository(db), {
    client,
  })
  const signal = new AbortController().signal
  await expect(importIntoCollection(setName, randomUUID(), signal)).resolves.toEqual({
    ok: false,
    reason: 'not-found',
  })
  expect(await request('/sets')).toEqual([])
  expect(await request('/jobs')).toEqual([])

  const collection = await request('/collections', { name: 'Bot import' })
  const imported = await importIntoCollection(setName, collection.id, signal)
  expect(imported.ok).toBe(true)
  if (!imported.ok) return
  expect(imported.value.queued).toBe(0)
  expect(imported.value.stickerIds).toHaveLength(images.size)
  expect(await request('/scope', { collections: [collection.id] })).toMatchObject({
    stickerIds: expect.arrayContaining(imported.value.stickerIds),
  })

  const downloads = client.downloadSticker.mock.calls.length
  await expect(importIntoCollection(setName, collection.id, signal)).resolves.toMatchObject({
    ok: true,
    value: { setId: imported.value.setId, queued: 0 },
  })
  expect(client.downloadSticker).toHaveBeenCalledTimes(downloads)
  expect(await request('/collections')).toMatchObject([
    { id: collection.id, sets: [imported.value.setId] },
  ])
  expect(await request('/jobs')).toEqual([])
})

it('rejects an admin grant replaced during a download before publishing the import', async () => {
  const { request, client, images } = await fixture()
  const store = orm(db)
  const grant = { userId: '12', grantId: randomUUID() }
  const replacement = { ...grant, grantId: randomUUID() }
  await store.insert(administrators).values({ telegram_user_id: 12n, grant_id: grant.grantId })
  const { id } = await request('/collections', { name: 'Private import' })
  const { importIntoCollection } = createTelegramImportService(createImportRepository(db), {
    client,
  })
  const signal = new AbortController().signal
  client.downloadSticker.mockImplementation(async (fileId) => {
    if (fileId === 'fixture-file-4') {
      await store.delete(administrators).where(eq(administrators.telegram_user_id, 12n))
      await store
        .insert(administrators)
        .values({ telegram_user_id: 12n, grant_id: replacement.grantId })
    }
    return images.get(fileId)!
  })
  await expect(importIntoCollection(setName, id, signal, grant)).resolves.toEqual({
    ok: false,
    reason: 'conflict',
  })
  expect(await request('/sets')).toEqual([])
  expect(await request('/stickers')).toEqual([])
  client.downloadSticker.mockImplementation(async (fileId) => images.get(fileId)!)
  await expect(importIntoCollection(setName, id, signal, replacement)).resolves.toMatchObject({
    ok: true,
    value: { queued: 0 },
  })
  const other = await request('/collections', { name: 'Separate collection' })
  const wrongUser = { ...replacement, userId: '13' }
  await expect(importIntoCollection(setName, other.id, signal, wrongUser)).resolves.toEqual({
    ok: false,
    reason: 'conflict',
  })
  expect(await request('/scope', { collections: [other.id] })).toMatchObject({ stickerIds: [] })
})

it.runIf(process.env.DOCKER_TEST === '1')(
  'deduplicates simultaneous confirmations of separate previews for the same set',
  async () => {
    const { request, images } = await fixture()
    const first = await request(previewPath, { link })
    const second = await request(previewPath, { link })
    const receipts = await Promise.all([
      request(confirmPath, { id: first.id }),
      request(confirmPath, { id: second.id }),
    ])
    const [left, right] = receipts
    expect(left.setId).toBe(right.setId)
    expect(left.queued + right.queued).toBe(0)
    expect([...left.stickerIds].sort()).toEqual([...right.stickerIds].sort())
    expect(await request('/sets')).toHaveLength(1)
    expect(await request('/stickers')).toHaveLength(images.size)
    const collection = await request('/collections', { name: 'Concurrent analysis' })
    await request('/collections/set', {
      collectionId: collection.id,
      setId: left.setId,
      follow: true,
    })
    const confirmation = { type: 'set', id: left.setId, stickerIds: left.stickerIds }
    const [firstBatch, secondBatch] = await Promise.all([
      request('/analysis/confirm', confirmation),
      request('/analysis/confirm', confirmation),
    ])
    expect(firstBatch.queued + secondBatch.queued).toBe(images.size)
    expect(await request('/jobs')).toHaveLength(images.size)
  },
)

it('leaves no catalog records when a full-pack download fails and can retry the same preview', async () => {
  const { request, client, images } = await fixture()
  const preview = await request(previewPath, { link })
  const sampled = new Set(client.downloadSticker.mock.calls.map(([fileId]) => fileId))
  const missing = [...images.keys()].find((fileId) => !sampled.has(fileId))
  if (!missing) throw new Error('Expected a sticker outside the preview sample.')
  const downloads = client.downloadSticker.getMockImplementation()
  if (!downloads) throw new Error('Missing Telegram download fixture.')
  client.downloadSticker.mockImplementation(async (fileId, signal) => {
    if (fileId === missing) throw new Error('Origin download failed.')
    return downloads(fileId, signal)
  })

  await request(confirmPath, { id: preview.id }, 502)
  expect(await request('/sets')).toEqual([])
  expect(await request('/stickers')).toEqual([])
  expect(await request('/jobs')).toEqual([])
  client.downloadSticker.mockImplementation(downloads)
  const imported = await request(confirmPath, { id: preview.id })
  expect(imported.queued).toBe(0)
  expect(await request('/sets')).toHaveLength(1)
})

it('rejects malformed requests and unavailable previews without contacting Telegram', async () => {
  const { app, request, provider, client, assets } = await fixture()
  const invalidHost = 'https://example.com/addstickers/stickers'
  await request(previewPath, { link: invalidHost }, 400)
  await request(confirmPath, { id: randomUUID() }, 404)
  expect(client.getStickerSet).not.toHaveBeenCalled()
  expect(client.downloadSticker).not.toHaveBeenCalled()

  const foreign = await app.request(previewPath, {
    method: 'POST',
    headers: { Origin: 'https://example.com', 'Content-Type': 'application/json' },
    body: JSON.stringify({ link }),
  })
  expect(foreign.status).toBe(403)
  const disabled = createRuntime(db, assets, provider).app
  const response = await disabled.request(previewPath, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ link }),
  })
  expect(response.status).toBe(503)
})
