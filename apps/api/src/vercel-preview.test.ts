import type { Pool } from 'pg'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { previewAccess } from './platform/dashboard-access.js'
import { orm } from './platform/db.js'
import { collections, jobs, usageEvents } from './platform/schema.js'
import { dockerFixture } from './testing/docker-fixture.js'
import { testDatabase } from './testing/test-db.js'
import handler, { createPreview } from './vercel-preview.js'

const origin = 'https://preview.example.test'
const env = {
  VERCEL_ENV: 'preview',
  DASHBOARD_ORIGIN: origin,
  TELEGRAM_CLIENT_ID: '1234',
  TELEGRAM_LOGIN_SECRET: 'synthetic-login-secret',
  TELEGRAM_OWNER_IDS: '5678',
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

function preview() {
  const access = previewAccess(env)
  // Keep the real login challenge and session store, simulating only the identity exchange.
  access.login.exchange = async (code) => ({ userId: code, displayName: 'Test account' })
  const handle = createPreview(db, access)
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

  async function login() {
    const response = await callback(env.TELEGRAM_OWNER_IDS)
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
  return { handle, get, post, callback, login }
}

it('requires a fixed HTTPS preview origin, owner login and no worker or migration secrets', () => {
  for (const invalid of [
    { VERCEL_ENV: 'production' },
    { DASHBOARD_ORIGIN: 'http://preview.example.test' },
    { DASHBOARD_ORIGIN: origin + '/api' },
    { TELEGRAM_CLIENT_ID: '' },
    { TELEGRAM_LOGIN_SECRET: '' },
    { TELEGRAM_OWNER_IDS: '' },
    { TELEGRAM_OWNER_IDS: undefined, TELEGRAM_ADMIN_ID: '1234' },
    { TELEGRAM_BOT_TOKEN: 'not-allowed' },
    { OPENAI_API_KEY: 'not-allowed' },
    { OPENAI_KEY_ENCRYPTION_KEY: 'not-allowed' },
    { DATABASE_URL_UNPOOLED: 'not-allowed' },
  ])
    expect(() => previewAccess({ ...env, ...invalid })).toThrow()
})

it('returns a non-cacheable error instead of falling back to local access', async () => {
  vi.stubEnv('VERCEL_ENV', 'production')
  vi.stubEnv('DASHBOARD_ORIGIN', origin)
  try {
    const response = await handler.fetch(new Request(origin + '/api/auth/session'))
    expect(response.status).toBe(503)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual({ error: 'Preview configuration is incomplete.' })
  } finally {
    vi.unstubAllEnvs()
  }
})

it('protects the /api adapter and Swagger and invalidates cookies on same-origin logout', async () => {
  const { handle, get, post, callback, login } = preview()
  expect((await handle(new Request(origin + '/auth/session'))).status).toBe(404)
  expect((await handle(new Request('https://foreign.example.test/api/auth/login'))).status).toBe(
    403,
  )
  expect((await callback('9999')).status).toBe(403)
  for (const path of [
    '/docs',
    '/openapi.json',
    '/collections',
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
  expect((await post('/auth/logout', cookie, {}, 'https://foreign.example.test')).status).toBe(403)
  const read = await get('/collections', cookie)
  expect(read.headers.get('cache-control')).toBe('no-store')
  expect(await read.json()).toMatchObject([{ id: collectionId, name: 'Synthetic' }])
  expect((await get('/jobs/events', cookie)).status).toBe(204)
  expect((await post('/auth/logout', cookie)).status).toBe(200)
  expect((await get('/collections', cookie)).status).toBe(401)
})

it('allows catalog reads and keyword search without creating jobs or billable usage', async () => {
  const { get, post, login } = preview()
  const cookie = await login()
  const selection = { collections: [collectionId] }
  expect((await post('/scope', cookie, selection)).status).toBe(200)
  const search = (mode: string) => post('/search', cookie, { ...selection, query: 'hello', mode })
  for (const mode of ['text', 'description']) {
    const response = await search(mode)
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      panels: [{ mode, status: 'ok', providerCalls: 0 }],
    })
  }
  for (const mode of ['vector', 'agent', 'compare'])
    expect((await search(mode)).status, mode).toBe(403)
  expect((await search('unknown')).status).toBe(400)

  const schema = await (await get('/openapi.json', cookie)).json()
  expect(schema.servers).toEqual([{ url: '/api' }])
  expect(schema.paths['/settings'].post).toBeDefined()
  const exceptions = new Set([
    '/auth/logout',
    '/scope',
    '/search',
    '/stickers/history',
    '/stickers/reviews',
    '/analysis/preview',
  ])
  for (const path of Object.keys(schema.paths)) {
    if (!schema.paths[path].post || exceptions.has(path)) continue
    expect((await post(path, cookie)).status, path).toBe(403)
  }
  expect(await orm(db).select().from(jobs)).toEqual([])
  expect(await orm(db).select().from(usageEvents)).toEqual([])
})

it('reports expired pending charges without changing billing state in preview', async () => {
  const { get, login } = preview()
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
    expect(await response.json()).toMatchObject({
      daily: [{ outcome: 'pending', reserved: 20 }],
      held: [],
    })
    expect(await store.select().from(usageEvents).where(event)).toEqual([pending])
  } finally {
    await store.delete(usageEvents).where(event)
  }
})
