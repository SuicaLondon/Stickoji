import { createHash, randomBytes } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import type { Pool } from 'pg'
import sharp from 'sharp'
import { eq, inArray } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { analysisEstimate } from '../../shared/analysis-cost.js'
import * as ffmpeg from './catalog/ffmpeg.js'
import { dimensions } from './contracts/inference.js'
import { hostedDashboardAccess } from './platform/dashboard-access.js'
import { openAIRequest } from './platform/openai/client.js'
import { provider } from './platform/provider.js'
import { TelegramApiError } from './platform/telegram/client.js'
import { TelegramLoginError } from './platform/telegram/login.js'
import { webhookPath, webhookSecret } from './platform/telegram/webhook.js'
import { createHostedBot } from './vercel-telegram.js'
import { orm } from './platform/db.js'
import { createUsageRepository } from './repositories/usage-store.js'
import {
  administrators,
  auditLog,
  collections,
  jobs,
  openAIKeys,
  previews,
  setStickers,
  stickers,
  stickerSets,
  telegramStickerFiles,
  usageEvents,
} from './platform/schema.js'
import { RetryDelivery } from './services/hosted-analysis.js'
import type { OpenAIConfig } from './services/openai-dispatch.js'
import { createHostedAnalysisWorker } from './vercel-analysis.js'
import { acceptCandidate } from './testing/accept-candidate.js'
import { dockerFixture } from './testing/docker-fixture.js'
import { simulatedTelegram } from './testing/simulated-telegram.js'
import { testDatabase } from './testing/test-db.js'
import handler, { createHostedDashboard } from './vercel-preview.js'

const preview = {
  VERCEL_ENV: 'preview',
  DASHBOARD_ORIGIN: 'https://preview.example.test',
  TELEGRAM_CLIENT_ID: '1234',
  TELEGRAM_LOGIN_SECRET: 'synthetic-login-secret',
  TELEGRAM_OWNER_IDS: '5678',
}

const production = {
  ...preview,
  VERCEL_ENV: 'production',
  DASHBOARD_ORIGIN: 'https://stickoji.example.test',
  OPENAI_API_KEY: 'synthetic-bot-key',
  CRON_SECRET: 'synthetic-scheduler-secret',
}

let db: Pool
let dispose: () => Promise<void>
let collectionId: string
beforeAll(async () => {
  if (process.env.DOCKER_TEST === '1') {
    const fixture = await dockerFixture()
    db = fixture.db
    dispose = fixture.dispose
  } else {
    db = await testDatabase()
    dispose = () => db.end()
  }
  const [collection] = await orm(db).insert(collections).values({ name: 'Synthetic' }).returning()
  collectionId = collection.id
}, 20_000)
afterAll(async () => dispose?.())

function dashboard(
  env: typeof preview & OpenAIConfig & { TELEGRAM_BOT_TOKEN?: string },
  client?: ReturnType<typeof simulatedTelegram>,
  send?: (jobId: string) => Promise<void>,
) {
  const origin = env.DASHBOARD_ORIGIN
  const access = hostedDashboardAccess(env)
  if (client && access.telegram) access.telegram.client = client
  // Keep the real login challenge and session store, simulating only the identity exchange.
  access.login.exchange = async (code) => ({ userId: code, displayName: 'Test account' })
  const handle = createHostedDashboard(db, access, send)
  const get = (path: string, cookie = '') =>
    handle(new Request(origin + '/api' + path, { headers: { cookie } }))
  const post = (path: string, cookie: string, data = {}, from = origin) =>
    handle(
      new Request(origin + '/api' + path, {
        method: 'POST',
        headers: { cookie, origin: from, 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      }),
    )

  async function callback(code: string) {
    const response = await get('/auth/login')
    expect(response.status).toBe(302)
    const params = new URL(response.headers.get('location')!).searchParams
    expect(params.get('redirect_uri')).toBe(origin + '/api/auth/callback')
    expect(params.get('client_id')).toBe(env.TELEGRAM_CLIENT_ID)
    const cookie = response.headers.get('set-cookie')!
    expect(cookie).toContain('Secure')
    return get(
      '/auth/callback?code=' + code + '&state=' + params.get('state'),
      cookie.split(';')[0],
    )
  }

  async function login(userId = env.TELEGRAM_OWNER_IDS) {
    const response = await callback(userId)
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe(origin + '/')
    const session = response.headers
      .getSetCookie()
      .find((item) => item.startsWith('dashboard_session='))
    expect(session).toContain('Secure')
    expect(session).toContain('HttpOnly')
    expect(session).toContain('SameSite=Lax')
    return session!.split(';')[0]
  }
  return { handle, get, post, callback, login, access }
}

it('keeps login errors private and logs only the failed stage', async () => {
  const { callback, access, get } = dashboard(production)
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    expect((await get('/auth/callback')).status).toBe(400)
    access.login.exchange = async () => {
      throw new TelegramLoginError('nonce')
    }
    const failed = await callback('private-code')
    expect(failed.status).toBe(502)
    expect(await failed.json()).toEqual({ error: 'Sign-in failed. Try again.' })
    expect(warn.mock.calls).toEqual([
      ['Dashboard login failed: challenge'],
      ['Dashboard login failed: nonce'],
    ])
  } finally {
    warn.mockRestore()
  }
})

it('rejects unrecognized deployment environments', () => {
  for (const VERCEL_ENV of [undefined, 'development', 'custom'])
    expect(() => hostedDashboardAccess({ ...preview, VERCEL_ENV })).toThrow()
})

it('only accepts the login bot for production downloads', () => {
  expect(() => hostedDashboardAccess({ ...preview, TELEGRAM_BOT_TOKEN: '1234:fixture' })).toThrow()
  expect(() =>
    hostedDashboardAccess({ ...production, TELEGRAM_BOT_TOKEN: '12345:fixture' }),
  ).toThrow()
})

it('streams verified Telegram originals to owners and excludes unrelated previews', async () => {
  const image = await sharp({ create: { width: 8, height: 8, channels: 3, background: 'blue' } })
    .webp()
    .toBuffer()
  const digest = createHash('sha256').update(image).digest('hex')
  const path = '/assets/' + digest
  const store = orm(db)
  const media = { digest, format: 'webp', moving: false }
  const file = { uniqueId: 'unique', fileId: 'fixture' }
  await store.insert(previews).values({
    items: [],
    telegram_set: {
      shortName: 'Test',
      name: 'Test',
      files: [file],
      samples: [{ ...media, ...file }],
    },
  })
  const telegram = vi.fn<typeof fetch>()
  vi.stubGlobal('fetch', telegram)
  try {
    const { get, handle, post, login, callback } = dashboard({
      ...production,
      TELEGRAM_BOT_TOKEN: '1234:fixture',
    })
    const cookie = await login()
    expect((await get(path, cookie)).status).toBe(404)
    const [sticker] = await store.insert(stickers).values(media).returning()
    await store.insert(telegramStickerFiles).values({
      sticker_id: sticker.id,
      file_unique_id: file.uniqueId,
      file_id: file.fileId,
    })
    expect((await get(path)).status).toBe(401)
    expect((await callback('9999')).status).toBe(403)
    const foreign = new Request(production.DASHBOARD_ORIGIN + '/api' + path, {
      headers: { cookie, origin: preview.DASHBOARD_ORIGIN },
    })
    expect((await handle(foreign)).status).toBe(403)
    expect((await post('/imports/telegram/preview', cookie)).status).toBe(400)
    expect(telegram).not.toHaveBeenCalled()

    const metadata = () => Response.json({ ok: true, result: { file_path: 'stickers/test.webp' } })
    telegram
      .mockResolvedValueOnce(metadata())
      .mockResolvedValueOnce(new Response(new Uint8Array(image)))
    const response = await get(path, cookie)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/webp')
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(Buffer.from(await response.arrayBuffer())).toEqual(image)
    expect(telegram.mock.calls[0][1]?.body).toBe(JSON.stringify({ file_id: file.fileId }))
    expect(telegram).toHaveBeenCalledTimes(2)

    telegram
      .mockResolvedValueOnce(metadata())
      .mockResolvedValueOnce(new Response('different image'))
    expect((await get(path, cookie)).status).toBe(502)
    telegram.mockRejectedValueOnce(new Error('private download URL'))
    const failure = await get(path, cookie)
    expect(failure.status).toBe(502)
    expect(await failure.json()).toEqual({ error: 'Sticker unavailable. Try again later.' })
    expect((await post('/auth/logout', cookie)).status).toBe(200)
    expect((await get(path, cookie)).status).toBe(401)
    expect(telegram).toHaveBeenCalledTimes(5)
  } finally {
    vi.unstubAllGlobals()
  }
})

it.each([false, true])(
  'rejects an admin import revoked during download (reinvited: %s)',
  async (reinvited) => {
    const bot = simulatedTelegram()
    const env = { ...production, TELEGRAM_BOT_TOKEN: '1234:fixture' }
    const { post, login, get } = dashboard(env, bot)
    const store = orm(db)
    const grant = () => store.insert(administrators).values({ telegram_user_id: 7020n })
    const owner = await login()
    const revoke = () => post('/admins/revoke', owner, { userId: '7020' })
    await grant()
    const admin = await login('7020')
    const name = 'e2e_garden_by_stickoji_bot'
    const staged = await post('/imports/telegram/preview', admin, {
      link: 'https://t.me/addstickers/' + name,
    })
    expect(staged.status).toBe(200)
    const { id, samples } = await staged.json()
    const sample = '/assets/' + samples[0].digest
    expect((await get(sample, admin)).status).toBe(200)

    let start!: () => void
    let release!: () => void
    const started = new Promise<void>((resolve) => {
      start = resolve
    })
    const paused = new Promise<void>((resolve) => {
      release = resolve
    })
    const download = bot.downloadSticker
    bot.downloadSticker = async (fileId, signal) => {
      if (fileId === name + ':3') {
        start()
        await paused
      }
      return download(fileId, signal)
    }
    const confirm = (cookie: string) => post('/imports/telegram/confirm', cookie, { id })
    const importing = confirm(admin)
    await started
    expect((await revoke()).status).toBe(200)
    if (reinvited) await grant()
    release()
    expect((await importing).status).toBe(409)
    const imported = eq(stickerSets.telegram_short_name, name)
    expect(await store.select().from(stickerSets).where(imported)).toEqual([])
    if (reinvited) {
      const fresh = await login('7020')
      expect((await get(sample, fresh)).status).toBe(404)
      expect((await confirm(fresh)).status).toBe(404)
      await revoke()
    }
  },
)

it('scopes hosted samples to one owner and imports only after confirmation without analysis', async () => {
  const env = { ...production, TELEGRAM_BOT_TOKEN: '1234:fixture', TELEGRAM_OWNER_IDS: '5678,8765' }
  const bot = simulatedTelegram()
  const download = vi.spyOn(bot, 'downloadSticker')
  const { post, login, get } = dashboard(env, bot)
  const cookie = await login('5678')
  const other = await login('8765')
  const previewPath = '/imports/telegram/preview'
  const confirmPath = '/imports/telegram/confirm'
  const input = { link: 'https://t.me/addstickers/e2e_garden_by_stickoji_bot' }
  const store = orm(db)
  const sets = () => store.select().from(stickerSets).where(eq(stickerSets.name, 'Garden Friends'))
  expect((await post(previewPath, '', input)).status).toBe(401)
  expect((await post(previewPath, cookie, input, preview.DASHBOARD_ORIGIN)).status).toBe(403)
  const response = await post(previewPath, cookie, input)
  expect(response.status).toBe(200)
  const staged = await response.json()
  expect(staged).toMatchObject({ stickerCount: 5, alreadyImported: false, analysisEnabled: false })
  expect(staged.samples).toHaveLength(3)
  expect(download).toHaveBeenCalledTimes(3)
  const path = '/assets/' + staged.samples[0].digest
  const confirm = { id: staged.id }
  expect((await get(path, other)).status).toBe(404)
  expect((await post(confirmPath, other, confirm)).status).toBe(404)
  expect((await get(path, cookie)).status).toBe(200)
  expect(await sets()).toEqual([])

  // A second serverless instance can confirm the preview with the original session.
  const next = dashboard(env, bot)
  const receipt = await (await next.post(confirmPath, cookie, confirm)).json()
  expect(receipt.queued).toBe(0)
  expect(receipt.stickerIds).toHaveLength(5)
  expect((await get(path, other)).status).toBe(200)
  expect(await (await post(confirmPath, cookie, confirm)).json()).toEqual(receipt)
  expect(await (await post(previewPath, cookie, input)).json()).toMatchObject({
    alreadyImported: true,
    analysisEnabled: false,
  })
  expect(await sets()).toHaveLength(1)
  expect(await store.select().from(jobs)).toEqual([])
  expect(await store.select().from(usageEvents)).toEqual([])
})

it('expires unconfirmed hosted previews and their sample media after 30 minutes', async () => {
  const { post, login, get } = dashboard(
    { ...production, TELEGRAM_BOT_TOKEN: '1234:fixture' },
    simulatedTelegram(),
  )
  const cookie = await login()
  const input = { link: 'https://t.me/addstickers/e2e_cleared_by_stickoji_bot' }
  const path = '/imports/telegram/preview'
  const { samples, id } = await (await post(path, cookie, input)).json()
  const store = orm(db)
  const expired = eq(previews.id, id)
  await store
    .update(previews)
    .set({ created_at: new Date(Date.now() - 31 * 60_000) })
    .where(expired)
  expect((await get('/assets/' + samples[0].digest, cookie)).status).toBe(404)
  expect((await post('/imports/telegram/confirm', cookie, { id })).status).toBe(404)
  expect((await post(path, cookie, input)).status).toBe(200)
  expect(await store.select().from(previews).where(expired)).toEqual([])
})

it('keeps owner sessions bound to one environment and login origin', async () => {
  const cookie = await dashboard(preview).login()
  for (const env of [
    production,
    { ...preview, VERCEL_ENV: 'production' },
    { ...preview, DASHBOARD_ORIGIN: 'https://another.example.test' },
  ]) {
    const response = await dashboard(env).get('/collections', cookie)
    expect(response.status).toBe(401)
  }
})

it('rejects production credentials in PR previews', () => {
  for (const key of [
    'OPENAI_API_KEY',
    'OPENAI_KEY_ENCRYPTION_KEY',
    'CRON_SECRET',
    'TELEGRAM_BOT_TOKEN',
  ]) {
    expect(() => hostedDashboardAccess({ ...preview, [key]: '1234:synthetic' })).toThrow()
  }
})

describe.each([preview, production])('$VERCEL_ENV', (env) => {
  const origin = env.DASHBOARD_ORIGIN

  it('requires a fixed HTTPS origin, owner login and no migration credentials', () => {
    for (const invalid of [
      { DASHBOARD_ORIGIN: undefined },
      { DASHBOARD_ORIGIN: 'http://preview.example.test' },
      { DASHBOARD_ORIGIN: origin + '/api' },
      { TELEGRAM_CLIENT_ID: '' },
      { TELEGRAM_CLIENT_ID: 'not-numeric' },
      { TELEGRAM_LOGIN_SECRET: '' },
      { TELEGRAM_OWNER_IDS: '' },
      { TELEGRAM_OWNER_IDS: 'invalid' },
      { TELEGRAM_OWNER_IDS: undefined, TELEGRAM_ADMIN_ID: '1234' },
      { TELEGRAM_BOT_TOKEN: 'not-allowed' },
      { DATABASE_URL_UNPOOLED: 'not-allowed' },
    ])
      expect(() => hostedDashboardAccess({ ...env, ...invalid })).toThrow()
  })

  it('returns a non-cacheable error instead of falling back to local access', async () => {
    for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value)
    vi.stubEnv('TELEGRAM_LOGIN_SECRET', '')
    try {
      const response = await handler.fetch(new Request(origin + '/api/auth/session'))
      expect(response.status).toBe(503)
      expect(response.headers.get('cache-control')).toBe('no-store')
      expect(await response.json()).toEqual({ error: 'Dashboard configuration is incomplete.' })
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('protects the /api adapter and Swagger and invalidates cookies on same-origin logout', async () => {
    const { handle, get, post, callback, login } = dashboard(env)
    expect((await handle(new Request(origin + '/auth/session'))).status).toBe(404)
    expect((await handle(new Request('https://foreign.example.test/api/auth/login'))).status).toBe(
      403,
    )
    expect((await callback('9999')).status).toBe(403)
    for (const path of [
      '/docs',
      '/openapi.json',
      '/collections',
      '/scope',
      '/jobs/events',
      '/swagger-ui-bundle.js',
    ]) {
      expect((await get(path)).status, path).toBe(401)
    }
    const cookie = await login()
    expect(await (await get('/auth/session', cookie)).json()).toEqual({
      mode: 'telegram',
      account: { userId: env.TELEGRAM_OWNER_IDS, role: 'owner' },
    })
    expect(await (await get('/docs', cookie)).text()).toContain('./openapi.json')
    expect((await get('/swagger-ui-bundle.js', cookie)).status).toBe(200)
    expect((await post('/auth/logout', cookie, {}, 'https://foreign.example.test')).status).toBe(
      403,
    )
    const read = await get('/collections', cookie)
    expect(read.headers.get('cache-control')).toBe('no-store')
    expect(await read.json()).toContainEqual(
      expect.objectContaining({ id: collectionId, name: 'Synthetic' }),
    )
    expect((await get('/jobs/events', cookie)).status).toBe(204)
    expect((await post('/auth/logout', cookie)).status).toBe(200)
    expect((await get('/collections', cookie)).status).toBe(401)
  })

  it('allows catalog reads and keyword search without creating jobs or billable usage', async () => {
    const { get, post, login } = dashboard(env)
    const cookie = await login()
    const asset = '/assets/' + 'a'.repeat(64)
    expect((await get(asset, cookie)).status).toBe(502)
    expect((await get(asset + '/preview', cookie)).status).toBe(502)
    const selection = { collections: [collectionId] }
    expect((await post('/scope', cookie, selection)).status).toBe(200)
    const search = (mode: string) => post('/search', cookie, { ...selection, query: 'hello', mode })
    for (const mode of ['text', 'description']) {
      const response = await search(mode)
      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({
        panels: [{ mode, status: 'ok', providerCalls: 0, toolLimit: 0 }],
      })
    }
    for (const mode of ['vector', 'agent', 'compare'])
      expect((await search(mode)).status, mode).toBe(403)
    expect((await search('unknown')).status).toBe(400)

    const schema = await (await get('/openapi.json', cookie)).json()
    expect(schema.servers).toEqual([{ url: '/api' }])
    expect(schema.paths['/settings'].post).toBeDefined()
    const syncReads = ['/jobs/sync', '/stickers/sync']
    for (const path of syncReads) {
      expect((await post(path, '')).status).toBe(401)
      const response = await post(path, cookie)
      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({ reset: true, cursor: expect.any(String) })
    }
    const exceptions = new Set([
      ...syncReads,
      '/auth/logout',
      '/scope',
      '/search',
      '/stickers/history',
      '/stickers/reviews',
      '/analysis/preview',
    ])
    const productionEdits = new Set([
      '/openai-keys/add',
      '/openai-keys/update',
      '/openai-keys/delete',
      '/openai-keys/test',
      '/settings',
      '/usage/reconcile',
      '/admins/invitations/create',
      '/admins/invitations/revoke',
      '/admins/revoke',
      '/imports/telegram/preview',
      '/imports/telegram/confirm',
      '/collections',
      '/collections/context',
      '/collections/set',
      '/collections/sticker',
      '/sets/context',
      '/stickers/tags',
      '/characters',
      '/characters/update',
      '/characters/delete',
      '/characters/variants',
      '/characters/variants/delete',
      '/characters/collection',
      '/characters/stickers',
      '/characters/review',
    ])
    for (const path of Object.keys(schema.paths)) {
      if (!schema.paths[path].post || exceptions.has(path)) continue
      if (env.VERCEL_ENV === 'production' && productionEdits.has(path)) {
        expect((await post(path, '')).status, path).toBe(401)
        expect((await post(path, cookie, {}, preview.DASHBOARD_ORIGIN)).status, path).toBe(403)
        const response = await post(path, cookie)
        if (path === '/admins/invitations/create') expect(response.status, path).toBe(502)
        else if (path === '/settings') expect(response.status, path).toBe(200)
        else if (path.startsWith('/imports/')) expect(response.status, path).toBe(503)
        else expect(response.status, path).toBe(400)
        continue
      }
      expect((await post(path, cookie)).status, path).toBe(403)
    }
    expect(await orm(db).select().from(jobs)).toEqual([])
    expect(await orm(db).select().from(usageEvents)).toEqual([])
  })

  it('lets only production owners reconcile expired interactive charges', async () => {
    const { get, login } = dashboard(env)
    const cookie = await login()
    const store = orm(db)
    const [pending] = await store
      .insert(usageEvents)
      .values({
        operation: 'query',
        model: 'test',
        reserved: 20,
        created_at: new Date(Date.now() - 4 * 60_000),
      })
      .returning()
    const event = eq(usageEvents.id, pending.id)
    try {
      const response = await get('/usage', cookie)
      expect(response.status).toBe(200)
      if (env.VERCEL_ENV === 'production') {
        expect(await response.json()).toMatchObject({
          daily: [{ outcome: 'uncertain', reserved: 20 }],
          held: [{ id: pending.id, reserved: 20 }],
        })
        const settle = () =>
          dashboard(env).post('/usage/reconcile', cookie, { id: pending.id, cost: 7 })
        expect((await settle()).status).toBe(200)
        expect((await settle()).status).toBe(409)
        expect(await store.select().from(usageEvents).where(event)).toMatchObject([
          { held: false, cost: 7, reserved: 0 },
        ])
        return
      }
      expect(await response.json()).toMatchObject({
        daily: [{ outcome: 'pending', reserved: 20 }],
        held: [],
      })
      expect(await store.select().from(usageEvents).where(event)).toEqual([pending])
    } finally {
      await store.delete(usageEvents).where(event)
    }
  })
})

it('lets production owners curate shared stickers without starting any worker jobs', async () => {
  const store = orm(db)
  const [set] = await store.insert(stickerSets).values({ name: 'Sample set' }).returning()
  const [sticker] = await store
    .insert(stickers)
    .values({ digest: 'b'.repeat(64), format: 'webp', moving: false })
    .returning()
  const stickerId = sticker.id
  await store.insert(setStickers).values({ set_id: set.id, sticker_id: stickerId })

  const { post, login } = dashboard(production)
  const cookie = await login()
  const request = async (path: string, data: object) => {
    const response = await post(path, cookie, data)
    expect(response.status, path).toBe(200)
    return response.json()
  }
  const draft = dashboard(preview)
  const tags = { id: stickerId, tags: ['waving'] }
  expect((await draft.post('/stickers/tags', await draft.login(), tags)).status).toBe(403)
  const { id: other } = await request('/collections', { name: 'Other' })
  await request('/collections/context', { id: other, context: 'Guests' })
  await request('/sets/context', { id: set.id, context: 'Greetings' })
  for (const id of [collectionId, other])
    await request('/collections/set', { collectionId: id, setId: set.id, follow: true })
  const both = { collections: [collectionId, other] }
  expect((await request('/scope', both)).stickerIds).toEqual([stickerId])
  await request('/collections/sticker', { collectionId, stickerId, mode: 'exclude' })
  expect((await request('/scope', { collections: [collectionId] })).stickerIds).toEqual([])
  expect((await request('/scope', both)).stickerIds).toEqual([stickerId])

  await request('/stickers/tags', tags)
  const { id: characterId } = await request('/characters', { name: 'Guest' })
  await request('/characters/update', { id: characterId, aliases: ['Visitor'] })
  await request('/characters/collection', { characterId, collectionId: other, linked: true })
  const { id: variantId } = await request('/characters/variants', {
    characterId,
    name: 'Raincoat',
    aliases: [],
    costume: true,
    visualFeatures: 'Yellow hood',
    avatarStickerId: stickerId,
  })
  await request('/characters/stickers', {
    characterId,
    variantId,
    stickerIds: [stickerId],
    mode: 'include',
  })
  await request('/characters/variants/delete', { id: variantId })
  await request('/characters/delete', { id: characterId })
  const audit = await store.select().from(auditLog).where(eq(auditLog.action, 'sticker.tags'))
  expect(audit).toMatchObject([
    { source: 'dashboard', actorId: BigInt(production.TELEGRAM_OWNER_IDS), targetId: stickerId },
  ])
  expect(await store.select().from(jobs)).toEqual([])
  expect(await store.select().from(usageEvents)).toEqual([])
})

describe('hosted analysis', () => {
  const env = { ...production, TELEGRAM_BOT_TOKEN: '1234:fixture' }
  const confirm = '/analysis/confirm'
  const scope = (id: string) => ({ type: 'sticker', id, stickerIds: [id] })

  it('restricts single-sticker requests to supported formats with a Telegram file', async () => {
    const store = orm(db)
    const [legacy, moving, localVideo, mislabeled, localAnimation] = await store
      .insert(stickers)
      .values([
        { digest: 'd'.repeat(64), format: 'webp', moving: false },
        { digest: 'e'.repeat(64), format: 'webp', moving: true },
        { digest: 'a1'.repeat(32), format: 'webm', moving: true },
        { digest: 'a2'.repeat(32), format: 'webm', moving: false },
        { digest: 'a3'.repeat(32), format: 'tgs', moving: true },
      ])
      .returning()
    await store
      .insert(telegramStickerFiles)
      .values(
        [moving, mislabeled].map(({ id }) => ({ sticker_id: id, file_unique_id: id, file_id: id })),
      )
    const send = vi.fn()
    const { post, get, login } = dashboard(env, simulatedTelegram(), send)
    const cookie = await login()
    const draft = dashboard(preview, undefined, send)
    const request = scope(legacy.id)
    const library = await get('/stickers', cookie)
    expect(await library.json()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: legacy.id, telegramBacked: false }),
        expect.objectContaining({ id: moving.id, telegramBacked: true }),
      ]),
    )
    expect((await draft.post(confirm, await draft.login(), request)).status).toBe(403)
    expect((await post(confirm, '', request)).status).toBe(401)
    expect((await post(confirm, cookie, request, preview.DASHBOARD_ORIGIN)).status).toBe(403)
    expect((await post('/stickers/analyze', cookie, { id: legacy.id })).status).toBe(403)
    for (const input of [
      { ...request, stickerIds: [moving.id] },
      { ...request, stickerIds: [legacy.id, moving.id] },
    ]) {
      expect((await post(confirm, cookie, input)).status).toBe(403)
    }
    for (const input of [
      request,
      scope(moving.id),
      scope(localVideo.id),
      scope(localAnimation.id),
      scope(mislabeled.id),
      { ...request, type: 'set' },
      { ...request, type: 'collection' },
    ]) {
      expect(await (await post('/analysis/preview', cookie, input)).json()).toMatchObject({
        stickerIds: [],
      })
      expect(await (await post(confirm, cookie, input)).json()).toEqual({
        stickerIds: [],
        queued: 0,
      })
    }
    expect(send).not.toHaveBeenCalled()
  })

  async function mixedSet(name: string) {
    const store = orm(db)
    const [set] = await store.insert(stickerSets).values({ name }).returning()
    const formats = ['webp', 'webp', 'webp', 'webp', 'webm', 'tgs', 'webp']
    const members = await store
      .insert(stickers)
      .values(
        formats.map((format, index) => ({
          digest: createHash('sha256')
            .update(name + index)
            .digest('hex'),
          format,
          moving: format !== 'webp',
        })),
      )
      .returning()
    // The final still is local-only. Even a forged selection cannot queue it.
    await store
      .insert(telegramStickerFiles)
      .values(
        members.slice(0, -1).map(({ id }) => ({ sticker_id: id, file_id: id, file_unique_id: id })),
      )
    const ids = members.map(({ id }) => id)
    await store.insert(setStickers).values(ids.map((id) => ({ set_id: set.id, sticker_id: id })))
    return { setId: set.id, ids, eligible: ids.slice(0, -1).sort() }
  }

  it('grants one private recipient dashboard access until the owner revokes it', async () => {
    const replies: { text: string; reply_markup?: unknown }[] = []
    const telegram = vi.fn<typeof fetch>(async (url, init) => {
      if (String(url).endsWith('/getMe'))
        return Response.json({ ok: true, result: { username: 'TestBot' } })
      if (!String(url).endsWith('/sendMessage')) throw new Error('Unexpected request')
      replies.push(JSON.parse(String(init?.body)))
      return Response.json({ ok: true, result: { message_id: replies.length } })
    })
    vi.stubGlobal('fetch', telegram)
    const send = vi.fn().mockResolvedValue(undefined)
    const app = dashboard(env, simulatedTelegram(), send)
    const receive = createHostedBot(db, env)
    vi.unstubAllGlobals()
    const owner = await app.login()
    const invite = async () => {
      const response = await app.post('/admins/invitations/create', owner)
      expect(response.status).toBe(200)
      const { link, id } = await response.json()
      expect(link).toMatch(/^https:\/\/t\.me\/TestBot\?start=invite_/)
      return { id, start: new URL(link).searchParams.get('start') }
    }
    async function claim(updateId: number, id: number, start: string | null, firstName?: string) {
      const message = {
        from: { id, first_name: firstName },
        chat: { id, type: 'private' },
        text: '/start ' + start,
      }
      const response = await receive(
        new Request(env.DASHBOARD_ORIGIN + webhookPath, {
          method: 'POST',
          headers: { 'x-telegram-bot-api-secret-token': webhookSecret(env.TELEGRAM_BOT_TOKEN) },
          body: JSON.stringify({ update_id: updateId, message }),
        }),
      )
      expect(response.status).toBe(204)
      expect(replies).toHaveLength(updateId)
      return replies[updateId - 1]
    }
    const cancelled = await invite()
    expect((await app.post('/admins/invitations/revoke', owner, { id: cancelled.id })).status).toBe(
      200,
    )
    expect((await claim(1, 7001, cancelled.start)).text).toContain('no longer available')
    expect((await app.callback('7001')).status).toBe(403)
    const { start } = await invite()
    expect(await claim(2, 7001, start, 'New recipient')).toMatchObject({
      reply_markup: { inline_keyboard: [[{ text: 'Open dashboard', url: env.DASHBOARD_ORIGIN }]] },
    })
    expect((await claim(3, 7002, start)).text).toContain('no longer available')
    expect((await app.callback('7002')).status).toBe(403)
    const profile = '/admins/profile?userId=7001'
    telegram.mockClear()
    const roster = await (await app.get('/admins', owner)).json()
    expect(roster.profiles).toContainEqual({ userId: '7001', displayName: 'New recipient' })
    expect(roster.profiles).not.toContainEqual(expect.objectContaining({ userId: '7002' }))
    expect((await app.get('/admins/profile?userId=7002', owner)).status).toBe(404)
    expect(telegram).not.toHaveBeenCalled()
    telegram.mockResolvedValueOnce(
      Response.json({
        ok: true,
        result: { id: 7001, type: 'private', first_name: 'Current', username: 'new_handle' },
      }),
    )
    expect(await (await app.get(profile, owner)).json()).toEqual({
      displayName: 'Current',
      username: 'new_handle',
      photo: null,
    })
    telegram.mockRejectedValueOnce(new Error('Telegram credentials must stay private'))
    expect(await (await app.get(profile, owner)).json()).toEqual({
      displayName: null,
      username: null,
      photo: null,
    })
    const cookie = await app.login('7001')
    expect(await (await app.get('/auth/session', cookie)).json()).toMatchObject({
      account: { role: 'admin', userId: '7001' },
    })
    expect((await dashboard(preview).callback('7001')).status).toBe(403)
    expect((await app.get('/collections', cookie)).status).toBe(200)
    expect((await app.get(profile, cookie)).status).toBe(403)
    const input = { userId: '7001' }
    expect((await app.post('/admins/revoke', owner, input)).status).toBe(200)
    expect((await app.get(profile, owner)).status).toBe(404)
    expect(telegram).toHaveBeenCalledTimes(2)
    expect((await app.get('/stickers', cookie)).status).toBe(401)
    expect((await app.post('/collections', cookie, { name: 'Too late' })).status).toBe(401)
    expect((await app.callback('7001')).status).toBe(403)
    await claim(4, 7001, (await invite()).start)
    const renewed = await (await app.get('/admins', owner)).json()
    expect(renewed.profiles).toContainEqual({ userId: '7001', displayName: null })
    expect((await app.get('/collections', cookie)).status).toBe(401)
    expect((await app.get('/collections', await app.login('7001'))).status).toBe(200)
    expect((await app.post('/admins/revoke', owner, input)).status).toBe(200)
    expect(send).not.toHaveBeenCalled()
  })

  it('lets admins curate and confirm analysis without access to management or usage', async () => {
    const send = vi.fn().mockResolvedValue(undefined)
    const app = dashboard(env, simulatedTelegram(), send)
    const owner = await app.login()
    const store = orm(db)
    await store.insert(administrators).values({ telegram_user_id: 7010n })
    const admin = await app.login('7010')
    for (const path of [
      '/usage',
      '/settings',
      '/admins',
      '/admins/invitations',
      '/audit',
      '/openai-keys',
      '/docs',
      '/openapi.json',
    ]) {
      expect((await app.get(path, owner)).status, path).toBe(200)
      expect((await app.get(path, admin)).status, path).toBe(403)
      const head = await app.handle(
        new Request(env.DASHBOARD_ORIGIN + '/api' + path, {
          method: 'HEAD',
          headers: { cookie: admin },
        }),
      )
      expect(head.status, path).toBe(403)
    }
    for (const path of [
      '/admins/invitations/create',
      '/admins/invitations/revoke',
      '/admins/revoke',
      '/usage/reconcile',
      '/settings',
      '/openai-keys/add',
      '/openai-keys/update',
      '/openai-keys/delete',
      '/openai-keys/test',
      '/characters/draft/preview',
      '/characters/draft',
    ])
      expect((await app.post(path, admin)).status, path).toBe(403)

    for (const mode of ['agent', 'compare', 'vector']) {
      const input = { mode, collections: [collectionId], query: 'hello' }
      expect((await app.post('/search', admin, input)).status).toBe(403)
    }

    const { setId, eligible } = await mixedSet('Admin analysis')
    const collection = await app.post('/collections', admin, { name: 'Admin collection' })
    expect(collection.status).toBe(200)
    const { id } = await collection.json()
    const link = { collectionId: id, setId, follow: true }
    expect((await app.post('/collections/set', admin, link)).status).toBe(200)
    const scopes = await app.get('/scope', admin)
    expect(scopes.headers.get('cache-control')).toBe('no-store')
    expect(await scopes.json()).toContainEqual({
      collectionId: id,
      stickerIds: expect.arrayContaining(eligible),
    })
    const sticker = { type: 'sticker', id: eligible[0] }
    const quote = await app.post('/analysis/preview', admin, sticker)
    expect(await quote.json()).toEqual({
      stickerIds: [sticker.id],
      estimatedMicros: analysisEstimate,
    })
    expect(send).not.toHaveBeenCalled()
    expect((await app.post(confirm, admin, scope(sticker.id))).status).toBe(200)
    expect(send).toHaveBeenCalledTimes(1)
    const [[jobId]] = send.mock.calls
    const sync = async (cookie: string, cursor?: string) => {
      const response = await app.post('/jobs/sync', cookie, { cursor })
      expect(response.status).toBe(200)
      return response.json()
    }
    const snapshot = await sync(admin)
    expect(snapshot.reset).toBe(true)
    expect((await app.post('/stickers/sync', admin)).status).toBe(200)
    const charge = {
      state: 'held' as const,
      attempt_id: crypto.randomUUID(),
      error: 'Check billing.',
    }
    await store.update(jobs).set(charge).where(eq(jobs.id, jobId))
    const delta = await sync(admin, snapshot.cursor)
    expect(delta.reset).toBe(false)
    expect(delta.items).toContainEqual(
      expect.objectContaining({ id: jobId, state: 'held', attempt_id: null, error: null }),
    )
    expect((await sync(owner, snapshot.cursor)).items).toContainEqual(
      expect.objectContaining({ id: jobId, ...charge }),
    )
    const queue = async (cookie: string) => (await app.get('/jobs', cookie)).json()
    expect(await queue(owner)).toContainEqual(expect.objectContaining({ id: jobId, ...charge }))
    expect(await queue(admin)).toContainEqual(
      expect.objectContaining({ id: jobId, state: 'held', attempt_id: null, error: null }),
    )
    await store.insert(usageEvents).values({
      id: charge.attempt_id,
      job_id: jobId,
      operation: 'analysis',
      model: 'test',
      held: true,
      outcome: 'uncertain',
      reserved: 1,
    })
    expect(await createUsageRepository(db).reconcileHeldCharge(charge.attempt_id, 1)).toBe(true)
    expect(await queue(owner)).toContainEqual(
      expect.objectContaining({
        id: jobId,
        state: 'failed',
        error: 'Charge reconciled. Retry manually.',
      }),
    )
    expect(await queue(admin)).toContainEqual(
      expect.objectContaining({ id: jobId, state: 'failed', attempt_id: null, error: null }),
    )
    await store.delete(usageEvents).where(eq(usageEvents.id, charge.attempt_id))
    const deliveryError = 'Queue delivery failed. Retry this job.'
    await store.update(jobs).set({ error: deliveryError }).where(eq(jobs.id, jobId))
    expect(await queue(admin)).toContainEqual(
      expect.objectContaining({ id: jobId, attempt_id: null, error: deliveryError }),
    )
    const retry = () => app.post('/jobs/retry-batch', admin, { ids: [jobId] })
    expect(await (await retry()).json()).toEqual({ accepted: 1, unconfirmed: 0, skipped: 0 })
    expect(send).toHaveBeenLastCalledWith(jobId)
    const log = await app.get('/audit?actorId=7010', owner)
    const { items } = await log.json()
    expect(items).toContainEqual(expect.objectContaining({ source: 'dashboard', targetId: id }))
    expect(items).toContainEqual(
      expect.objectContaining({
        action: 'analysis.retry',
        targetId: sticker.id,
        changes: expect.objectContaining({ jobId, reason: deliveryError }),
      }),
    )
    expect((await app.post('/admins/revoke', owner, { userId: '7010' })).status).toBe(200)
    expect((await app.post(confirm, admin, scope(eligible[1]))).status).toBe(401)
    expect((await retry()).status).toBe(401)
    expect(send).toHaveBeenCalledTimes(2)
  })

  async function ownerDashboard(bot = simulatedTelegram()) {
    const send = vi.fn<(jobId: string) => Promise<void>>().mockResolvedValue(undefined)
    const { get, post, login } = dashboard(env, bot, send)
    const cookie = await login()
    const request = async (path: string, input: object) => {
      const response = await post(path, cookie, input)
      expect(response.status, path).toBe(200)
      return response.json()
    }
    return { send, get, post, login, cookie, request }
  }

  it('queues WebP, WebM and TGS only once across overlapping sets and collections', async () => {
    const { send, post, cookie, request } = await ownerDashboard()
    const { setId, ids, eligible } = await mixedSet('Mixed media')
    const set = { type: 'set', id: setId }
    const first = await request('/collections', { name: 'First batch' })
    const second = await request('/collections', { name: 'Second batch' })
    for (const { id } of [first, second])
      await request('/collections/set', { collectionId: id, setId, follow: true })
    const collection = { type: 'collection', id: first.id }
    const other = { type: 'collection', id: second.id }
    const quote = { stickerIds: eligible, estimatedMicros: eligible.length * analysisEstimate }
    for (const input of [set, collection, other])
      expect(await request('/analysis/preview', input)).toEqual(quote)
    const [removed, omitted, ...remaining] = eligible
    const selection = {
      ...collection,
      stickerIds: [...ids.filter((id) => id !== omitted), remaining[0]],
    }
    const draft = dashboard(preview, undefined, send)
    expect((await draft.post(confirm, await draft.login(), selection)).status).toBe(403)
    expect((await post(confirm, '', selection)).status).toBe(401)
    expect((await post(confirm, cookie, selection, preview.DASHBOARD_ORIGIN)).status).toBe(403)
    const store = orm(db)
    const records = () => store.select().from(jobs).where(inArray(jobs.sticker_id, ids))
    expect(await records()).toEqual([])
    expect(send).not.toHaveBeenCalled()

    // A member removed after preview remains eligible in the other collection and full set.
    await request('/collections/sticker', {
      collectionId: first.id,
      stickerId: removed,
      mode: 'exclude',
    })
    expect(await request(confirm, selection)).toEqual({ stickerIds: remaining, queued: 4 })
    expect(await request(confirm, selection)).toEqual({ stickerIds: [], queued: 0 })
    expect(send).toHaveBeenCalledTimes(4)
    expect(await request('/analysis/preview', other)).toEqual({
      stickerIds: [removed, omitted],
      estimatedMicros: 2 * analysisEstimate,
    })
    expect(await request(confirm, { ...set, stickerIds: ids })).toEqual({
      stickerIds: [removed, omitted],
      queued: 2,
    })
    const queued = await records()
    expect(queued.map((row) => row.sticker_id).sort()).toEqual(eligible)
    expect(queued.every((row) => row.hosted && row.state === 'queued')).toBe(true)
    expect(send.mock.calls.flat().sort()).toEqual(queued.map((row) => row.id).sort())
  })

  it('keeps successful set deliveries when one send fails and only retries the failed job', async () => {
    const { setId, eligible } = await mixedSet('Partial delivery')
    const send = vi
      .fn<(jobId: string) => Promise<void>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(undefined)
    const { post, login } = dashboard(env, simulatedTelegram(), send)
    const cookie = await login()
    const selection = { type: 'set', id: setId, stickerIds: eligible }
    const response = await post(confirm, cookie, selection)
    expect(response.status).toBe(502)
    expect(await response.json()).toEqual({
      error: 'Analysis queue unavailable. Check the queue before retrying.',
    })
    // The first group of deliveries fails, but the final sticker must still be sent.
    const [[failed]] = send.mock.calls
    const rows = await orm(db).select().from(jobs).where(inArray(jobs.sticker_id, eligible))
    expect(rows).toHaveLength(eligible.length)
    expect(send.mock.calls.flat().sort()).toEqual(rows.map(({ id }) => id).sort())
    expect(rows.filter((row) => row.state === 'failed')).toMatchObject([{ id: failed }])
    expect(rows.filter((row) => row.state === 'queued')).toHaveLength(eligible.length - 1)
    expect(await (await post(confirm, cookie, selection)).json()).toEqual({
      stickerIds: [],
      queued: 0,
    })
    const retry = { id: failed, action: 'retry' }
    expect((await post('/jobs/retry', cookie, retry)).status).toBe(200)
    expect(send).toHaveBeenCalledTimes(eligible.length + 1)
    expect(send).toHaveBeenLastCalledWith(failed)
  })

  it('rechecks hosted retry eligibility and continues the batch after a delivery failure', async () => {
    const { request, send } = await ownerDashboard()
    const { ids } = await mixedSet('Batch retry')
    const store = orm(db)
    const [failed, paused, omitted, stalled, expired, held, unsupported] = await store
      .insert(jobs)
      .values([
        { sticker_id: ids[0], state: 'failed', hosted: true },
        { sticker_id: ids[1], state: 'paused', hosted: true },
        { sticker_id: ids[2], state: 'failed', hosted: true },
        { sticker_id: ids[3], state: 'queued', hosted: true, available_at: new Date(0) },
        { sticker_id: ids[4], state: 'running', hosted: true, lease_until: new Date(0) },
        { sticker_id: ids[5], state: 'held', hosted: true },
        { sticker_id: ids[6], state: 'failed' },
      ])
      .returning()
    const selected = [failed, paused, stalled, expired, held, unsupported].map(({ id }) => id)
    send.mockRejectedValueOnce(new Error('offline'))
    const result = await request('/jobs/retry-batch', { ids: [...selected, paused.id] })
    expect(result).toEqual({ accepted: 1, unconfirmed: 1, skipped: 4 })
    expect(send.mock.calls.flat().sort()).toEqual([failed.id, paused.id].sort())
    const [[missed], [sent]] = send.mock.calls
    const rows = await store.select().from(jobs).where(inArray(jobs.sticker_id, ids))
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: missed, state: 'failed' }),
        expect.objectContaining({ id: sent, state: 'queued' }),
        omitted,
        stalled,
        expired,
        held,
        unsupported,
      ]),
    )
  })

  it('processes just the confirmed job once per stage and waits for review on replacement', async () => {
    const bot = simulatedTelegram()
    const { send, post, cookie, request } = await ownerDashboard(bot)
    const staged = await request('/imports/telegram/preview', {
      link: 'https://t.me/addstickers/e2e_cleared_by_stickoji_bot',
    })
    expect(staged.analysisEnabled).toBe(true)
    const receipt = await request('/imports/telegram/confirm', { id: staged.id })
    expect(receipt.queued).toBe(0)
    const [other, id] = receipt.stickerIds
    expect(await request('/analysis/preview', scope(id))).toMatchObject({ stickerIds: [id] })
    expect(send).not.toHaveBeenCalled()

    // The older, eligible sibling must not be claimed or sent as a reference image.
    const store = orm(db)
    const [sibling] = await store.insert(jobs).values({ sticker_id: other }).returning()
    expect(await request(confirm, scope(id))).toEqual({ stickerIds: [id], queued: 1 })
    expect(await request(confirm, scope(id))).toEqual({ stickerIds: [], queued: 0 })
    expect(send).toHaveBeenCalledTimes(1)
    const [[jobId]] = send.mock.calls
    const download = vi.spyOn(bot, 'downloadSticker')
    const value = {
      text: 'Hello',
      description: 'A smiling face',
      characters: [],
      actions: [],
      emotions: ['happy'],
      intent: [],
      tags: [],
      motion: null,
    }
    const analyze = vi.fn(async () => ({ value, inputTokens: 100, outputTokens: 10 }))
    const embed = vi.fn(async () => ({
      value: Array<number>(dimensions).fill(0.1),
      inputTokens: 20,
    }))
    const deliver = createHostedAnalysisWorker(db, bot, { analyze, embed })
    await deliver(jobId)
    await deliver(jobId)
    expect(download).toHaveBeenCalledTimes(1)
    expect(analyze).toHaveBeenCalledTimes(1)
    expect(embed).toHaveBeenCalledTimes(1)
    expect(await store.select().from(jobs).where(eq(jobs.id, sibling.id))).toEqual([sibling])
    const charges = await store.select().from(usageEvents).where(eq(usageEvents.job_id, jobId))
    expect(charges.map((e) => e.operation).sort()).toEqual(['analysis', 'embedding'])
    expect(charges.every((e) => e.outcome === 'success' && e.reserved === 0)).toBe(true)

    const collection = await request('/collections', { name: 'Searchable version' })
    await request('/collections/set', {
      collectionId: collection.id,
      setId: receipt.setId,
      follow: true,
    })
    const query = vi
      .spyOn(provider, 'embed')
      .mockImplementation(() =>
        openAIRequest(async () => ({ value: Array<number>(dimensions).fill(0.1), inputTokens: 5 })),
      )
    const decide = vi.spyOn(provider, 'decide').mockImplementation(() =>
      openAIRequest(async () => ({
        value: { calls: [], ids: [], clarification: 'Which smile?' },
        inputTokens: 20,
        outputTokens: 4,
      })),
    )
    try {
      const search = await request('/search', {
        mode: 'compare',
        query: 'smile',
        collections: [collection.id],
      })
      expect(search.panels).toMatchObject([
        { mode: 'text', providerCalls: 0 },
        { mode: 'description', providerCalls: 0 },
        { mode: 'vector', status: 'ok', providerCalls: 1 },
        { mode: 'agent', status: 'clarify', providerCalls: 1 },
      ])
    } finally {
      query.mockRestore()
      decide.mockRestore()
    }
    const history = () => request('/stickers/history', { id })
    const original = await history()
    expect(original).toHaveLength(1)
    const set = { type: 'set', id: receipt.setId }
    expect(await request('/analysis/preview', set)).toEqual({ stickerIds: [], estimatedMicros: 0 })
    const repeat = { ...set, reanalyze: true }
    const quote = await request('/analysis/preview', repeat)
    expect(quote).toEqual({
      stickerIds: [id],
      revisionIds: { [id]: original[0].id },
      estimatedMicros: analysisEstimate,
    })
    expect(await request('/analysis/preview', { ...scope(id), reanalyze: true })).toEqual(quote)
    expect((await post(confirm, cookie, { ...repeat, stickerIds: [id] })).status).toBe(400)
    const reanalysis = { ...repeat, stickerIds: quote.stickerIds, revisionIds: quote.revisionIds }
    expect(await request(confirm, reanalysis)).toEqual({ stickerIds: [id], queued: 1 })
    const [reviewId] = send.mock.calls[1]
    await deliver(reviewId)
    expect(await history()).toEqual(original)
    expect(embed).toHaveBeenCalledTimes(1)
    const correction = await post('/stickers/reviews/decide', cookie, {
      reviewId,
      baseRevisionId: original[0].id,
      stickerId: id,
      action: 'merge',
      fromCandidate: [],
      edits: { text: 'Manual correction' },
    })
    expect(correction.status).toBe(200)
    expect(await history()).toEqual(original)
    expect(send).toHaveBeenNthCalledWith(3, reviewId)
    await deliver(reviewId)
    const edited = await history()
    expect(edited).toMatchObject([
      { active: true, data: { text: 'Manual correction' } },
      { active: false, id: original[0].id },
    ])
    const manual = await request('/stickers/reviews/edit', {
      baseRevisionId: edited[0].id,
      stickerId: id,
      edits: { text: 'Another suggestion' },
    })
    expect(manual.state).toBe('review')
    await request('/stickers/reviews/decide', {
      reviewId: manual.id,
      baseRevisionId: edited[0].id,
      stickerId: id,
      action: 'keep',
    })
    expect(await history()).toEqual(edited)
    expect(await request(confirm, reanalysis)).toEqual({ stickerIds: [], queued: 0 })
    expect(send).toHaveBeenCalledTimes(3)
    expect(analyze).toHaveBeenCalledTimes(2)
    expect(embed).toHaveBeenCalledTimes(2)
  })

  it.each([1, 4])(
    'publishes a TGS once after sampling %i frame(s) on confirmation',
    async (count) => {
      const bot = simulatedTelegram()
      const colors = ['#ff0000', '#00ff00', '#0000ff', '#ffff00'].slice(0, count)
      const layers = colors.map((sc, i) => ({
        ty: 1,
        ind: i + 1,
        ip: i + 3,
        op: i + 4,
        sw: 16,
        sh: 32,
        sc,
        ks: {},
      }))
      const bytes = gzipSync(JSON.stringify({ layers, fr: 30, ip: 3, op: count + 3, w: 32, h: 32 }))
      bot.getStickerSet = async (name) => ({
        name,
        title: 'Color animation',
        sticker_type: 'regular',
        stickers: [{ file_id: name, file_unique_id: name, is_video: false, is_animated: true }],
      })
      bot.downloadSticker = async () => bytes
      const { send, request } = await ownerDashboard(bot)
      const preview = await request('/imports/telegram/preview', {
        link: 'https://t.me/addstickers/color_animation_' + count,
      })
      const receipt = await request('/imports/telegram/confirm', { id: preview.id })
      expect(receipt.queued).toBe(0)
      const [id] = receipt.stickerIds
      expect(await request('/analysis/preview', scope(id))).toEqual({
        stickerIds: [id],
        estimatedMicros: analysisEstimate,
      })
      expect(send).not.toHaveBeenCalled()
      await request(confirm, scope(id))
      const [[jobId]] = send.mock.calls
      const analyze = vi.fn(async (images: Buffer[]) => ({
        inputTokens: images.length * 25,
        outputTokens: 10,
        value: {
          text: '',
          description: 'A colorful rectangle',
          characters: [],
          actions: [],
          emotions: [],
          intent: [],
          tags: [],
          motion: null,
        },
      }))
      const embed = vi.fn(async () => ({
        value: Array<number>(dimensions).fill(0.1),
        inputTokens: 20,
      }))
      const deliver = createHostedAnalysisWorker(db, bot, { analyze, embed })
      await deliver(jobId)
      await deliver(jobId)
      expect(analyze).toHaveBeenCalledOnce()
      const [[images]] = analyze.mock.calls
      expect(images).toHaveLength(count)
      for (const [i, frame] of images.entries()) {
        const pixels = await sharp(frame).raw().toBuffer()
        expect(pixels.toString('hex', 0, 4)).toBe(colors[i].slice(1) + 'ff')
        expect(pixels[32 * 4 - 1]).toBe(0)
      }
      expect(embed).toHaveBeenCalledOnce()
      expect(await request('/stickers/history', { id })).toHaveLength(1)
    },
  )

  it('requires four WebM frames before billing and reviews motion changes before publication', async () => {
    // The simulated decoder accepts a minimal WebM header and returns ordered colors.
    const video = Buffer.from('1a45dfa39f428681014282847765626d185380671f43b675', 'hex')
    const frames = ['red', 'green', 'blue', 'yellow'].map((color) => Buffer.from(color))
    const bot = simulatedTelegram()
    bot.getStickerSet = async (name) => ({
      name,
      title: 'Color cycle',
      sticker_type: 'regular',
      stickers: [{ file_id: 'clip', file_unique_id: 'clip', is_video: true, is_animated: false }],
    })
    bot.downloadSticker = async () => video
    const { send, request } = await ownerDashboard(bot)
    const preview = await request('/imports/telegram/preview', {
      link: 'https://t.me/addstickers/color_cycle',
    })
    const receipt = await request('/imports/telegram/confirm', { id: preview.id })
    expect(receipt.queued).toBe(0)
    const [id] = receipt.stickerIds
    expect(await request('/analysis/preview', scope(id))).toEqual({
      stickerIds: [id],
      estimatedMicros: analysisEstimate,
    })
    expect(send).not.toHaveBeenCalled()
    await request(confirm, scope(id))
    const [[jobId]] = send.mock.calls
    const analyze = vi.fn(async (images: Buffer[]) => ({
      inputTokens: 100,
      outputTokens: 10,
      value: {
        text: '',
        description: 'A square',
        characters: [],
        actions: [],
        emotions: [],
        intent: [],
        tags: [],
        motion: images.map(String).join(' to '),
      },
    }))
    const embed = vi.fn(async () => ({
      value: Array<number>(dimensions).fill(0.1),
      inputTokens: 20,
    }))
    const deliver = createHostedAnalysisWorker(db, bot, { analyze, embed })
    const decode = vi
      .spyOn(ffmpeg, 'ffmpegFrames')
      .mockResolvedValueOnce(frames.slice(0, 3))
      .mockResolvedValue(frames)
    try {
      await deliver(jobId)
      expect(decode).toHaveBeenCalledOnce()
      expect(analyze).not.toHaveBeenCalled()
      const charges = await orm(db).select().from(usageEvents).where(eq(usageEvents.job_id, jobId))
      expect(charges).toEqual([])
      await request('/jobs/retry', { id: jobId, action: 'retry' })
      expect(send).toHaveBeenNthCalledWith(2, jobId)
      // An interrupted download must not repeat frame extraction or inference.
      const download = vi
        .spyOn(bot, 'downloadSticker')
        .mockRejectedValueOnce(new TelegramApiError('getFile', 429, 0))
      await deliver(jobId)
      await deliver(jobId)
      expect(download).toHaveBeenCalledTimes(2)
      expect(decode).toHaveBeenCalledTimes(2)
      expect(decode.mock.calls[1].slice(0, 3)).toEqual([video, 'webm', [0, 1 / 3, 2 / 3, 1]])
      expect(analyze).toHaveBeenCalledOnce()
      expect(embed).toHaveBeenCalledOnce()
      const history = () => request('/stickers/history', { id })
      const [original] = await history()
      expect(original.data.motion).toBe('red to green to blue to yellow')

      const repeat = { ...scope(id), reanalyze: true, revisionIds: { [id]: original.id } }
      await request(confirm, repeat)
      const [reviewId] = send.mock.calls[2]
      decode.mockResolvedValueOnce(frames.toReversed())
      await deliver(reviewId)
      expect(await history()).toEqual([original])
      await acceptCandidate(request, id)
      expect(send).toHaveBeenNthCalledWith(4, reviewId)
      await deliver(reviewId)
      expect(await history()).toMatchObject([
        { active: true, data: { motion: 'yellow to blue to green to red' } },
        { active: false, id: original.id },
      ])
      expect(analyze).toHaveBeenCalledTimes(2)
      expect(embed).toHaveBeenCalledTimes(2)
    } finally {
      decode.mockRestore()
    }
  })

  it('recovers a temporary download failure before analysis and preserves failed stages on retry', async () => {
    const bot = simulatedTelegram()
    const { send, request } = await ownerDashboard(bot)
    const fileId = 'e2e_flaky_by_stickoji_bot:1'
    const digest = createHash('sha256')
      .update(await bot.downloadSticker(fileId))
      .digest('hex')
    const store = orm(db)
    const [{ id }] = await store
      .insert(stickers)
      .values({ digest, format: 'webp', moving: false })
      .returning()
    await store.insert(telegramStickerFiles).values({
      sticker_id: id,
      file_unique_id: 'download-retry',
      file_id: fileId,
    })
    await request(confirm, scope(id))
    const [[jobId]] = send.mock.calls
    const download = vi.spyOn(bot, 'downloadSticker')
    const analyze = vi.fn(async () => ({
      inputTokens: 100,
      outputTokens: 10,
      value: {
        text: '',
        description: 'A face',
        characters: [],
        actions: [],
        emotions: [],
        intent: [],
        tags: [],
        motion: null,
      },
    }))
    const embed = vi.fn(async () => ({
      value: Array<number>(dimensions).fill(0.1),
      inputTokens: 20,
    }))
    const deliver = createHostedAnalysisWorker(db, bot, { analyze, embed })
    download.mockRejectedValueOnce(new TelegramApiError('getFile', 404))
    await deliver(jobId)
    expect(download).toHaveBeenCalledOnce()
    expect(analyze).not.toHaveBeenCalled()
    expect(await store.select().from(usageEvents).where(eq(usageEvents.job_id, jobId))).toEqual([])

    await request('/jobs/retry', { id: jobId, action: 'retry' })
    download.mockRejectedValueOnce(new TelegramApiError('downloadSticker', 503))
    await deliver(jobId)
    await deliver(jobId)
    expect(download).toHaveBeenCalledTimes(3)
    expect(analyze).toHaveBeenCalledOnce()
    expect(embed).toHaveBeenCalledOnce()
    const history = await store.select().from(auditLog).where(eq(auditLog.targetId, id))
    expect(history.find((e) => e.action === 'analysis.retry')?.changes).toMatchObject({
      reason: 'Sticker download or verification failed.',
    })
  })

  it('permits explicit retry after a send failure but holds uncertain provider charges', async () => {
    const bot = simulatedTelegram()
    const fileId = 'e2e_flaky_by_stickoji_bot:0'
    const digest = createHash('sha256')
      .update(await bot.downloadSticker(fileId))
      .digest('hex')
    const store = orm(db)
    const [{ id }] = await store
      .insert(stickers)
      .values({ digest, format: 'webp', moving: false })
      .returning()
    await store.insert(telegramStickerFiles).values({
      sticker_id: id,
      file_unique_id: 'send-failure',
      file_id: fileId,
    })
    const send = vi
      .fn<(jobId: string) => Promise<void>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(undefined)
    const { post, login } = dashboard(env, bot, send)
    const cookie = await login()
    expect((await post(confirm, cookie, scope(id))).status).toBe(502)
    const [[jobId]] = send.mock.calls
    const state = async () => (await store.select().from(jobs).where(eq(jobs.id, jobId)))[0].state
    expect(await state()).toBe('failed')
    const analyze = vi.fn().mockRejectedValue(new DOMException('Lost response', 'TimeoutError'))
    const deliver = createHostedAnalysisWorker(db, bot, { analyze, embed: vi.fn() })
    await deliver(jobId)
    expect(analyze).not.toHaveBeenCalled()
    const retry = () => post('/jobs/retry', cookie, { id: jobId, action: 'retry' })
    expect((await retry()).status).toBe(200)
    const history = await store.select().from(auditLog).where(eq(auditLog.targetId, id))
    expect(history.find((e) => e.action === 'analysis.retry')?.changes).toMatchObject({
      reason: 'Queue delivery failed. Retry this job.',
    })
    expect(send).toHaveBeenNthCalledWith(2, jobId)
    await deliver(jobId)
    await deliver(jobId)
    expect(await state()).toBe('held')
    expect((await retry()).status).toBe(409)
    expect(analyze).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledTimes(2)
    expect(
      await store.select().from(usageEvents).where(eq(usageEvents.job_id, jobId)),
    ).toMatchObject([{ outcome: 'uncertain', held: true }])
  })

  // Each set holds one square in the color it is named after.
  function coloredSquares(uniqueId: string) {
    const bot = simulatedTelegram()
    bot.getStickerSet = async (name) => ({
      name,
      title: 'Square in ' + name,
      sticker_type: 'regular',
      stickers: [{ file_id: name, file_unique_id: uniqueId, is_video: false, is_animated: false }],
    })
    bot.downloadSticker = (background) =>
      sharp({ create: { width: 10, height: 10, channels: 3, background } })
        .webp()
        .toBuffer()
    return bot
  }

  async function importSquare(
    request: (path: string, input: object) => Promise<{ id: string; stickerIds: string[] }>,
    color: string,
  ) {
    const { id } = await request('/imports/telegram/preview', {
      link: 'https://t.me/addstickers/' + color,
    })
    const { stickerIds } = await request('/imports/telegram/confirm', { id })
    return stickerIds[0]
  }

  it('finishes an accepted job once even when the queue reports a failed send', async () => {
    const bot = coloredSquares('accepted-send')
    const { send, post, cookie, request } = await ownerDashboard(bot)
    const id = await importSquare(request, 'teal')
    const analyze = vi.fn(async () => ({
      inputTokens: 100,
      outputTokens: 10,
      value: {
        text: '',
        description: 'A square',
        characters: [],
        actions: [],
        emotions: [],
        intent: [],
        tags: [],
        motion: null,
      },
    }))
    const embed = vi
      .fn(async () => ({ value: Array<number>(dimensions).fill(0.1), inputTokens: 20 }))
      .mockRejectedValueOnce(Object.assign(new Error('Rate limit'), { statusCode: 429 }))
    const deliver = createHostedAnalysisWorker(db, bot, { analyze, embed })
    // The worker saves the analysis and postpones embedding before the send fails.
    send.mockImplementationOnce(async (jobId) => {
      await expect(deliver(jobId)).rejects.toThrow(RetryDelivery)
      throw new Error('Lost response')
    })
    expect((await post(confirm, cookie, scope(id))).status).toBe(502)
    const [[jobId]] = send.mock.calls
    const store = orm(db)
    const read = async () => (await store.select().from(jobs).where(eq(jobs.id, jobId)))[0]
    expect(await read()).toMatchObject({
      state: 'queued',
      stage: 'embedding',
      error: 'Rate limited. Retry scheduled.',
    })
    await store
      .update(jobs)
      .set({ available_at: new Date(0) })
      .where(eq(jobs.id, jobId))
    await deliver(jobId)
    await deliver(jobId)
    expect(await read()).toMatchObject({ state: 'completed' })
    expect(await request('/stickers/history', { id })).toHaveLength(1)
    const charges = await store.select().from(usageEvents).where(eq(usageEvents.job_id, jobId))
    expect(charges.map((event) => [event.operation, event.outcome]).sort()).toEqual([
      ['analysis', 'success'],
      ['embedding', 'failed'],
      ['embedding', 'success'],
    ])
    expect(charges.every((event) => event.reserved === 0)).toBe(true)
    expect(send).toHaveBeenCalledOnce()
  })

  it('reconciles a lost attempt after another import took its Telegram file', async () => {
    const bot = coloredSquares('moved-file')
    const { send, get, post, cookie, request } = await ownerDashboard(bot)
    const id = await importSquare(request, 'navy')
    await request(confirm, scope(id))
    const [[jobId]] = send.mock.calls
    let answer!: (error: Error) => void
    const analyze = vi.fn(
      () =>
        new Promise<never>((_, reject) => {
          answer = reject
        }),
    )
    const deliver = createHostedAnalysisWorker(db, bot, { analyze, embed: vi.fn() })
    const lost = deliver(jobId)
    await vi.waitFor(() => expect(analyze).toHaveBeenCalledOnce())
    await importSquare(request, 'olive')
    await expect(deliver(jobId)).rejects.toThrow(RetryDelivery)

    const store = orm(db)
    const job = eq(jobs.id, jobId)
    await store
      .update(jobs)
      .set({ lease_until: new Date(0) })
      .where(job)
    const { items } = await request('/jobs/sync', {})
    expect(items).toContainEqual(expect.objectContaining({ id: jobId, redeliverable: true }))
    expect(await request('/jobs/retry', { id: jobId, action: 'check' })).toMatchObject({
      state: 'held',
    })
    const { held } = await (await get('/usage', cookie)).json()
    const charge = held.find((event: { job_id: string }) => event.job_id === jobId)
    expect(charge).toMatchObject({ operation: 'analysis', reserved: expect.any(Number) })
    await request('/usage/reconcile', { id: charge.id, cost: 12 })
    const retry = { id: jobId, action: 'retry' }
    expect((await post('/jobs/retry', cookie, retry)).status).toBe(409)

    // The lost worker answers last. The reconciled charge and the failed job stay as they are.
    answer(new DOMException('Lost response', 'TimeoutError'))
    await lost
    expect(await store.select().from(jobs).where(job)).toMatchObject([
      { state: 'failed', error: 'Charge reconciled. Retry manually.' },
    ])
    expect(
      await store.select().from(usageEvents).where(eq(usageEvents.job_id, jobId)),
    ).toMatchObject([{ held: false, reserved: 0, cost: 12 }])
    expect(analyze).toHaveBeenCalledOnce()
    expect(send).toHaveBeenCalledOnce()
  })

  it('never pays for another analysis when a check arrives after the charge was settled', async () => {
    const bot = coloredSquares('returned-file')
    const { send, post, login, request } = await ownerDashboard(bot)
    const store = orm(db)
    await store.insert(administrators).values({ telegram_user_id: 7020n })
    const admin = await login('7020')
    const id = await importSquare(request, 'aqua')
    await request(confirm, scope(id))
    const [[jobId]] = send.mock.calls
    const value = {
      text: '',
      description: 'A square',
      characters: [],
      actions: [],
      emotions: [],
      intent: [],
      tags: [],
      motion: null,
    }
    const analyze = vi.fn(async () => ({ value, inputTokens: 100, outputTokens: 10 }))
    const embed = vi.fn(async () => ({
      value: Array<number>(dimensions).fill(0.1),
      inputTokens: 20,
    }))
    const deliver = createHostedAnalysisWorker(db, bot, { analyze, embed })

    // The worker disappears during its paid request and another import takes the sticker's file.
    analyze.mockReturnValueOnce(new Promise(() => {}))
    void deliver(jobId)
    await vi.waitFor(() => expect(analyze).toHaveBeenCalledOnce())
    await importSquare(request, 'coral')
    await store
      .update(jobs)
      .set({ lease_until: new Date(0) })
      .where(eq(jobs.id, jobId))
    const queue = await (await post('/jobs/sync', admin)).json()
    expect(queue.items).toContainEqual(
      expect.objectContaining({ id: jobId, state: 'running', redeliverable: true }),
    )

    // The owner checks the job first and records the charge. The same artwork then returns with
    // a third set, so the failed job could be analyzed again.
    const check = { id: jobId, action: 'check' }
    const held = await request('/jobs/retry', check)
    expect(held).toMatchObject({ state: 'held' })
    await request('/usage/reconcile', { id: held.attempt_id, cost: 12 })
    expect(await importSquare(request, 'cyan')).toBe(id)

    // The admin still sees the stalled job. A tab from before this release sends only its ID.
    const late = await post('/jobs/retry', admin, check)
    const outdated = await post('/jobs/retry', admin, { id: jobId })
    for (const [sent] of send.mock.calls.slice(1)) await deliver(sent)
    expect({
      late: late.status,
      outdated: outdated.status,
      deliveries: send.mock.calls.length - 1,
      analyses: analyze.mock.calls.length - 1,
    }).toEqual({ late: 409, outdated: 400, deliveries: 0, analyses: 0 })

    await request('/jobs/retry', { id: jobId, action: 'retry' })
    expect(send).toHaveBeenCalledTimes(2)
    await deliver(jobId)
    expect(analyze).toHaveBeenCalledTimes(2)
    expect(await request('/stickers/history', { id })).toMatchObject([{ active: true }])
  })
})

it('manages encrypted credentials across production instances without reactivating the fallback', async () => {
  const store = orm(db)
  const env = {
    ...production,
    TELEGRAM_BOT_TOKEN: '1234:fixture',
    OPENAI_KEY_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  }
  const apiKey = 'sk-synthetic-first-owner-key'
  const first = dashboard(env, simulatedTelegram(), vi.fn())
  const owner = await first.login()
  const path = '/openai-keys'
  const list = async () => (await first.get(path, owner)).json()
  const missing = dashboard(production)
  expect((await missing.post(path + '/add', owner, { apiKey })).status).toBe(409)
  expect(await list()).toEqual({ encryptionReady: true, environmentActive: true, items: [] })
  const added = await first.post(path + '/add', owner, { apiKey })
  expect(added.status).toBe(200)
  const { id } = await added.json()
  const second = dashboard({ ...env, OPENAI_API_KEY: '' }, simulatedTelegram(), vi.fn())
  const action = (verb: string, input = {}) =>
    second.post(path + '/' + verb, owner, { id, ...input })
  expect((await action('update', { priority: 9 })).status).toBe(200)
  const fake = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ data: [] }))
  vi.stubGlobal('fetch', fake)
  const draft = { description: 'A face', aliases: [], species: '', visualFeatures: 'Round' }
  const generate = vi
    .spyOn(provider, 'draftCharacter')
    .mockImplementation(() =>
      openAIRequest(async () => ({ value: draft, inputTokens: 100, outputTokens: 2 })),
    )
  const input = { name: 'Example', collectionIds: [collectionId] }
  const confirm = () => second.post('/characters/draft', owner, { ...input, confirmed: true })
  const settings = await (await first.get('/settings', owner)).json()
  try {
    expect(await (await action('test')).json()).toEqual({ ok: true, error: null })
    expect(fake).toHaveBeenCalledOnce()
    expect(new Headers(fake.mock.calls[0][1]?.headers).get('authorization')).toBe(
      'Bearer ' + apiKey,
    )
    expect((await second.post('/characters/draft/preview', owner, input)).status).toBe(200)
    expect((await second.post('/characters/draft', owner, input)).status).toBe(400)
    expect((await first.post('/settings', owner, { budget: 0 })).status).toBe(200)
    expect((await confirm()).status).toBe(409)
    expect(generate).not.toHaveBeenCalled()
    expect((await first.post('/settings', owner, { budget: 1_000_000 })).status).toBe(200)
    expect(await (await confirm()).json()).toMatchObject({ draft })
    expect(await list()).toMatchObject({
      environmentActive: false,
      items: [{ id, priority: 9, calls: 1, suffix: '-key', reserved: 0 }],
    })
    const locked = dashboard({
      ...env,
      OPENAI_KEY_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    })
    expect(await (await locked.get(path, owner)).json()).toMatchObject({ encryptionReady: false })
    expect((await locked.post(path + '/delete', owner, { id })).status).toBe(409)
    expect((await action('update', { enabled: false })).status).toBe(200)
    expect((await action('delete')).status).toBe(200)
    expect(
      (await first.post('/characters/draft', owner, { ...input, confirmed: true })).status,
    ).toBe(502)
    expect(await list()).toMatchObject({
      environmentActive: false,
      items: [{ deleted: true, calls: 1 }],
    })
    const [row] = await store.select().from(openAIKeys).where(eq(openAIKeys.id, id))
    expect(row.encrypted).toBeNull()
    const log = await store.select().from(auditLog).where(eq(auditLog.targetId, id))
    expect(log.map((entry) => entry.action)).toEqual(
      expect.arrayContaining([
        'openai-key.add',
        'openai-key.test',
        'openai-key.update',
        'openai-key.delete',
      ]),
    )
    const visible = JSON.stringify([
      await list(),
      log.map((entry) => entry.changes),
      await (await first.get('/usage', owner)).json(),
    ])
    expect(visible).not.toContain(apiKey)
    expect(visible).not.toContain(env.OPENAI_KEY_ENCRYPTION_KEY)
    expect(fake).toHaveBeenCalledOnce()
  } finally {
    generate.mockRestore()
    vi.unstubAllGlobals()
    await first.post('/settings', owner, settings)
  }
})
