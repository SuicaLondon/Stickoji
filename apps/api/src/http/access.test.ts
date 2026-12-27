import { createHash } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import type { Pool } from 'pg'
import { createRuntime } from '../bootstrap.js'
import { createAssets } from '../catalog/assets.js'
import { orm } from '../platform/db.js'
import {
  administrators,
  adminInvitations,
  collections,
  dashboardSessions,
} from '../platform/schema.js'
import { createLibraryRepository } from '../repositories/library-store.js'
import { telegramOwnerIds } from '../platform/telegram/owners.js'
import { dashboardAccess } from '../platform/dashboard-access.js'
import { createAccessRepository } from '../repositories/access-store.js'
import { createAdminInvitations } from '../services/admin-invitations.js'
import { dockerFixture } from '../testing/docker-fixture.js'
import { testDatabase } from '../testing/test-db.js'
import type { LoginProof } from '../services/access.js'

const origin = 'http://127.0.0.1:5173'
const ownerId = '1234'
const options = {
  cookieKey: 'test-only-key',
  botUsername: vi.fn(async () => 'StickojiTestBot'),
  origin,
  login: {
    authorize: ({ state }: LoginProof) => 'https://example.test/oauth?state=' + state,
    exchange: vi.fn(async (code: string) => ({ userId: code, displayName: 'Owner ' + code })),
  },
}
let db: Pool
let dispose: () => Promise<void>
beforeAll(async () => {
  if (process.env.DOCKER_TEST === '1') {
    const fixture = await dockerFixture()
    db = fixture.db
    dispose = fixture.dispose
  } else {
    db = await testDatabase()
    dispose = () => db.end()
  }
}, 20_000)
afterAll(async () => dispose?.())

function fixture(...ids: string[]) {
  const ownerIds = new Set(ids.length ? ids : [ownerId])
  const provider = { analyze: vi.fn(), embed: vi.fn(), decide: vi.fn() }
  const { app } = createRuntime(db, createAssets('.'), provider, undefined, {
    ...options,
    ownerIds,
  })
  const get = (path: string, cookie = '') => app.request(origin + path, { headers: { cookie } })
  const post = (path: string, cookie: string, input = {}, headers = {}) =>
    app.request(origin + path, {
      method: 'POST',
      headers: { origin, cookie, 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(input),
    })

  async function challenge(query = '') {
    const response = await get('/auth/login' + query)
    expect(response.status).toBe(302)
    const state = new URL(response.headers.get('location')!).searchParams.get('state')
    const cookie = response.headers.get('set-cookie')!.split(';')[0]
    return { cookie, state }
  }

  async function login(id: string, status = 302) {
    const { cookie, state } = await challenge()
    const res = await get('/auth/callback?code=' + id + '&state=' + state, cookie)
    expect(res.status).toBe(status)
    if (status !== 302) {
      expect(res.headers.get('Set-Cookie')).not.toContain('dashboard_session=')
      return ''
    }
    expect(res.headers.get('Location')).toBe(origin + '/')
    const session = res.headers.getSetCookie().find((item) => item.startsWith('dashboard_session='))
    expect(session).toContain('HttpOnly')
    expect(session).toContain('SameSite=Lax')
    return session!.split(';')[0]
  }

  async function invite(cookie: string) {
    const response = await post('/admins/invitations/create', cookie)
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    const { id, expiresAt, link } = (await response.json()) as Record<string, string>
    const match = /^https:\/\/t\.me\/StickojiTestBot\?start=invite_([a-zA-Z0-9_-]{43})$/.exec(link)
    expect(match).toBeTruthy()
    return { id, expiresAt, token: match![1] }
  }

  const store = createAccessRepository(db, ownerIds)
  const { redeem } = createAdminInvitations(store, ownerIds)
  return { get, post, login, challenge, app, invite, redeem }
}

it('returns to Collections only when requested at the start of sign-in', async () => {
  const { app, challenge, get } = fixture()
  const alias = await app.request('http://localhost:5173/auth/login?next=collections')
  expect(alias.headers.get('Location')).toBe(origin + '/api/auth/login?next=collections')

  for (const [query, extra, destination] of [
    ['?next=collections', '', '/#/collections'],
    ['?next=https://example.test', '', '/'],
    ['?next=management', '', '/'],
    ['', '&next=collections', '/'],
  ]) {
    const { cookie, state } = await challenge(query)
    const callback = '/auth/callback?code=1234&state=' + state + extra
    const response = await get(callback, cookie)
    expect(response.status).toBe(302)
    expect(response.headers.get('Location')).toBe(origin + destination)
  }
})

it('sends browser login failures back to the dashboard without credentials', async () => {
  const { app, challenge } = fixture()
  const { cookie, state } = await challenge()
  const headers = { cookie, accept: 'text/html' }
  const path = '/auth/callback?code=7890&state='
  const stale = await app.request(origin + path + 'invalid', { headers })
  expect(stale.headers.get('Location')).toBe('/?login=failed')
  const denied = await app.request(origin + path + state, { headers })
  expect(denied.headers.get('Location')).toBe('/?login=denied')
  expect(denied.headers.get('Set-Cookie')).not.toContain('dashboard_session=')
})

it('keeps unauthenticated development local and refuses incomplete production settings', () => {
  expect(dashboardAccess({})).toBeUndefined()
  expect(() => dashboardAccess({ VERCEL: '1' })).toThrow()
  expect(() => dashboardAccess({ NODE_ENV: 'production' })).toThrow()
  expect(() => dashboardAccess({ TELEGRAM_LOGIN_SECRET: 'test' })).toThrow()
  const configured = {
    TELEGRAM_LOGIN_SECRET: 'test',
    TELEGRAM_BOT_TOKEN: '123:test',
    TELEGRAM_ADMIN_ID: '1234',
  }
  expect(dashboardAccess(configured)?.ownerIds).toEqual(new Set(['1234']))
  expect(() => dashboardAccess({ ...configured, TELEGRAM_OWNER_IDS: '' })).toThrow()
  expect(() => dashboardAccess({ ...configured, TELEGRAM_ADMIN_ID: '9999999999999999' })).toThrow()
})

it('reads a distinct owner list for both clients without silently keeping a legacy ID', () => {
  const env = {
    TELEGRAM_ADMIN_ID: '9999',
    TELEGRAM_OWNER_IDS: ' 1234, 5678 ,1234 ',
    TELEGRAM_LOGIN_SECRET: 'test',
    TELEGRAM_BOT_TOKEN: '123:test',
  }
  const expected = new Set(['1234', '5678'])
  expect(telegramOwnerIds(env)).toEqual(expected)
  expect(dashboardAccess(env)?.ownerIds).toEqual(expected)
  expect(telegramOwnerIds({})).toEqual(new Set())
  expect(telegramOwnerIds({ ...env, TELEGRAM_OWNER_IDS: '  ' })).toEqual(new Set())
  for (const invalid of ['0', '-1', '01', '1.2', '1e3', 'name', '', '9007199254740992']) {
    expect(() => telegramOwnerIds({ ...env, TELEGRAM_OWNER_IDS: '1234,' + invalid })).toThrow()
  }
  expect(() => telegramOwnerIds({ TELEGRAM_ADMIN_ID: '1,2' })).toThrow()
})

it('protects the API, stream, media and documentation before loading any data', async () => {
  const { get } = fixture()
  for (const path of [
    '/jobs',
    '/jobs/events',
    '/assets/absent',
    '/assets/absent/preview',
    '/usage',
    '/settings',
    '/docs',
    '/openapi.json',
    '/admins',
    '/admins/profile?userId=1234',
    '/admins/invitations',
    '/audit',
    '/openai-keys',
    '/swagger-ui-bundle.js',
  ]) {
    expect((await get(path)).status, path).toBe(401)
  }
  expect(await (await get('/auth/session')).json()).toEqual({ mode: 'telegram', account: null })
})

// Another tab can sign in with another account. Its cookie then comes with the changes of a tab that
// still shows the first one.
it('refuses a change that names another account than its session has', async () => {
  const { get, post, login } = fixture(ownerId, '5612')
  const cookie = await login('5612')
  const create = (name: string, account: string) =>
    post('/collections', cookie, { name }, { 'X-Dashboard-Account': account })
  expect((await create('For another account', ownerId)).status).toBe(403)
  expect((await create('For this account', '5612')).status).toBe(200)
  const saved = await (await get('/collections', cookie)).text()
  expect(saved).toContain('For this account')
  expect(saved).not.toContain('For another account')
})

it('protects a paginated, read-only history across deletion and concurrent owner sessions', async () => {
  const { get, post, login, app } = fixture(ownerId, '5611')
  const owner = await login(ownerId)
  const second = await login('5611')
  const name = 'Private catalog name'
  const created = await post('/collections', owner, { name, actorId: '5611' })
  const { id } = await created.json()
  expect(created.status).toBe(200)
  const note = 'Private note invite_do_not_copy'
  expect((await post('/collections/context', second, { id, context: note })).status).toBe(200)
  expect((await post('/admins/revoke', owner, { userId: '5611' })).status).toBe(409)
  await orm(db).delete(collections).where(eq(collections.id, id))
  expect((await post('/collections/context', owner, { id, context: note })).status).toBe(404)
  const query = '/audit?targetId=' + id
  const first = await get(query + '&limit=2', second)
  expect(first.headers.get('Cache-Control')).toBe('no-store')
  const { items, nextBefore } = await first.json()
  expect(items).toMatchObject([
    { actorId: ownerId, outcome: 'failed', changes: { status: 404 } },
    {
      actorId: '5611',
      displayName: 'Owner 5611',
      action: 'collection.context',
      source: 'dashboard',
    },
  ])
  expect(nextBefore).toBe(items[1].id)
  const next = await (await get(query + '&before=' + nextBefore, owner)).json()
  expect(next.nextBefore).toBeNull()
  expect(next.items).toMatchObject([
    { actorId: ownerId, action: 'collection.create', targetId: id },
  ])
  const filtered = await (await get(query + '&actorId=5611', owner)).json()
  expect(filtered.items).toEqual([items[1]])
  const denied = await (await get('/audit?targetId=5611', owner)).json()
  expect(denied.items[0]).toMatchObject({ action: 'admin.revoke', outcome: 'denied' })
  expect(JSON.stringify([items, next])).not.toMatch(/Private|invite_|do_not_copy/)
  for (const filter of [
    'before=oops',
    'limit=101',
    'before=9223372036854775808',
    'actorId=0',
    'targetId=bad',
  ]) {
    expect((await get('/audit?' + filter, owner)).status).toBe(400)
  }
  for (const method of ['POST', 'PATCH', 'DELETE']) {
    const response = await app.request(origin + '/audit', {
      method,
      headers: { origin, cookie: owner },
    })
    expect(response.status).toBe(404)
  }
})

it.runIf(process.env.DOCKER_TEST === '1')(
  'isolates concurrent actors and rolls back an unauditable change',
  async () => {
    const { get, post, login } = fixture('601', '602')
    const [one, two] = await Promise.all([login('601'), login('602')])
    await Promise.all([
      post('/collections', one, { name: 'A' }),
      post('/collections', two, { name: 'B' }),
    ])
    const store = orm(db)
    for (const [name, user] of [
      ['A', '601'],
      ['B', '602'],
    ]) {
      const [target] = await store.select().from(collections).where(eq(collections.name, name))
      const { items } = await (await get('/audit?targetId=' + target.id, one)).json()
      expect(items).toMatchObject([{ actorId: user, displayName: 'Owner ' + user }])
    }
    // This constraint exists only in the disposable test schema.
    await db.query(
      "ALTER TABLE audit_log ADD CONSTRAINT reject_success CHECK (outcome <> 'success') NOT VALID",
    )
    try {
      await expect(createLibraryRepository(db).createCollection('Rollback')).rejects.toThrow()
      expect(
        await store.select().from(collections).where(eq(collections.name, 'Rollback')),
      ).toEqual([])
    } finally {
      await db.query('ALTER TABLE audit_log DROP CONSTRAINT reject_success')
    }
  },
)

it('issues a 24-hour link only to owners and never lists or stores a usable token', async () => {
  const { get, post, login, app, invite, redeem } = fixture(ownerId, '5678')
  const create = '/admins/invitations/create'
  const list = '/admins/invitations'
  const revoke = '/admins/invitations/revoke'
  options.botUsername.mockClear()
  const owner = await login(ownerId)
  const other = await login('5678')
  expect((await post(create, '')).status).toBe(401)
  expect((await post(revoke, '')).status).toBe(401)
  expect(
    (await app.request(origin + create, { method: 'POST', headers: { cookie: owner } })).status,
  ).toBe(403)
  expect((await post(create, owner, { userId: '42' })).status).toBe(400)
  expect(options.botUsername).not.toHaveBeenCalled()
  options.botUsername.mockRejectedValueOnce(new Error('private failure'))
  const failed = await post(create, owner)
  expect(failed.status).toBe(502)
  expect(await failed.text()).not.toContain('private failure')
  expect(await (await get(list, other)).json()).toEqual([])

  const { id, expiresAt, token } = await invite(owner)
  expect(Math.abs(Date.parse(expiresAt) - Date.now() - 86_400_000)).toBeLessThan(60_000)
  const [stored] = await orm(db).select().from(adminInvitations)
  expect(stored.token_hash).toBe(createHash('sha256').update(token).digest('hex'))
  expect(await (await get(list, other)).json()).toEqual([{ id, expiresAt }])
  expect((await post(revoke, other, { id })).status).toBe(200)
  expect(await redeem('42', token)).toBe('unavailable')
  expect((await post(revoke, owner, { id })).status).toBe(409)
  const expired = await invite(owner)
  await orm(db)
    .update(adminInvitations)
    .set({ expires_at: new Date(0) })
  expect(await redeem('42', expired.token)).toBe('unavailable')
  expect(await (await get(list, owner)).json()).toEqual([])
})

it('grants only bot access, preserves unused links and prevents replay after revocation', async () => {
  const { get, post, login, invite, redeem } = fixture()
  const owner = await login(ownerId)
  const first = await invite(owner)
  const second = await invite(owner)
  expect(await redeem(ownerId, first.token)).toBe('already')
  expect(await redeem('81', first.token + 'x')).toBe('unavailable')
  expect(await redeem('81', first.token)).toBe('granted')
  expect(await redeem('81', first.token)).toBe('already')
  expect(await redeem('81', second.token)).toBe('already')
  expect(await redeem('82', first.token)).toBe('unavailable')
  expect(await redeem('82', second.token)).toBe('granted')
  expect(await (await get('/admins', owner)).json()).toEqual({
    ownerIds: [ownerId],
    adminIds: ['81', '82'],
    profiles: [
      { userId: ownerId, displayName: 'Owner 1234' },
      { userId: '81', displayName: null },
      { userId: '82', displayName: null },
    ],
  })
  await login('81', 403)
  for (const userId of ['81', '82']) {
    expect((await post('/admins/revoke', owner, { userId })).status).toBe(200)
  }
  expect(await redeem('81', first.token)).toBe('unavailable')
  expect(await (await get('/admins/invitations', owner)).json()).toEqual([])
  const history = await (await get('/audit?targetId=81', owner)).json()
  expect(history.items).toMatchObject([
    { action: 'admin.revoke', actorId: ownerId, outcome: 'success' },
    { action: 'admin.grant', changes: { invitationId: first.id }, outcome: 'success' },
  ])
  const audit = await (await get('/audit', owner)).text()
  expect(audit).not.toContain(owner.split('=')[1])
  for (const { token } of [first, second]) {
    expect(audit).not.toContain(token)
    expect(audit).not.toContain(createHash('sha256').update(token).digest('hex'))
  }
})

it.runIf(process.env.DOCKER_TEST === '1')(
  'serializes racing claims on links and accounts',
  async () => {
    const { get, post, login, invite, redeem } = fixture()
    const owner = await login(ownerId)
    const first = await invite(owner)
    const claims = await Promise.all(['91', '92'].map((id) => redeem(id, first.token)))
    expect(claims.sort()).toEqual(['granted', 'unavailable'])
    expect((await post('/admins/invitations/revoke', owner, { id: first.id })).status).toBe(409)
    const links = [await invite(owner), await invite(owner)]
    const duplicates = await Promise.all(links.map(({ token }) => redeem('93', token)))
    expect(duplicates.sort()).toEqual(['already', 'granted'])
    const pending = await (await get('/admins/invitations', owner)).json()
    expect(pending).toHaveLength(1)
    const admins = await orm(db).select().from(administrators)
    expect(admins).toHaveLength(2)
    for (const admin of admins)
      await post('/admins/revoke', owner, { userId: String(admin.telegram_user_id) })
    await post('/admins/invitations/revoke', owner, { id: pending[0].id })
  },
)

it('rejects tampered challenges, login errors and unknown accounts', async () => {
  const { get, challenge, login } = fixture()
  const { cookie, state } = await challenge()
  options.login.exchange.mockClear()
  expect((await get('/auth/callback?code=1234&state=wrong', cookie)).status).toBe(400)
  expect((await get('/auth/callback?code=1234&state=' + state, cookie + 'x')).status).toBe(400)
  expect(options.login.exchange).not.toHaveBeenCalled()
  options.login.exchange.mockRejectedValueOnce(new Error('Rejected token'))
  await login('1234', 502)
  await login('9001', 403)
})

it('keeps a newer login challenge intact when an older tab returns', async () => {
  const { app, get, challenge } = fixture()
  const alias = await app.request('http://localhost:5173/auth/login')
  expect(alias.headers.get('Location')).toBe(origin + '/api/auth/login')
  expect(alias.headers.has('Set-Cookie')).toBe(false)

  const first = await challenge()
  const second = await challenge()
  const callback = '/auth/callback?code=1234&state='
  const stale = await get(callback + first.state, second.cookie)
  expect(stale.status).toBe(400)
  expect(stale.headers.has('Set-Cookie')).toBe(false)
  expect((await get(callback + second.state, second.cookie)).status).toBe(302)
})

it('rejects expired login proofs before exchanging the code', async () => {
  const { challenge, get } = fixture()
  const { state, cookie } = await challenge()
  options.login.exchange.mockClear()
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 601_000)
  try {
    expect((await get('/auth/callback?code=1234&state=' + state, cookie)).status).toBe(400)
    expect(options.login.exchange).not.toHaveBeenCalled()
  } finally {
    clock.mockRestore()
  }
})

it('denies both new bot-admin logins and sessions issued by the old shared dashboard', async () => {
  const { post, get, login } = fixture()
  const admin = { userId: '9876' }
  const store = orm(db)
  await store.insert(administrators).values({ telegram_user_id: BigInt(admin.userId) })
  const legacy = 'legacy-session'
  const cookie = 'dashboard_session=' + legacy
  await store.insert(dashboardSessions).values({
    telegram_user_id: BigInt(admin.userId),
    token_hash: createHash('sha256').update(legacy).digest('hex'),
    expires_at: new Date(Date.now() + 60_000),
  })
  await login(admin.userId, 403)
  // Promoting someone later must not upgrade a session from the shared dashboard.
  expect((await fixture(admin.userId).get('/stickers', cookie)).status).toBe(401)
  expect(await (await get('/auth/session', cookie)).json()).toEqual({
    mode: 'telegram',
    account: null,
  })
  for (const path of [
    '/docs',
    '/admins',
    '/openapi.json',
    '/jobs/events',
    '/assets/absent',
    '/usage',
    '/stickers',
  ]) {
    expect((await get(path, cookie)).status, path).toBe(401)
  }
  expect((await post('/analysis/confirm', cookie)).status).toBe(401)
  const owner = await login(ownerId)
  expect(await (await get('/admins', owner)).json()).toEqual({
    ownerIds: [ownerId],
    adminIds: [admin.userId],
    profiles: [
      { userId: ownerId, displayName: 'Owner 1234' },
      { userId: admin.userId, displayName: null },
    ],
  })
  expect((await post('/admins/grant', owner, admin)).status).toBe(404)
  expect((await post('/admins/revoke', owner, { userId: ownerId })).status).toBe(409)
  expect((await post('/admins/revoke', owner, admin)).status).toBe(200)
  expect((await get('/jobs', cookie)).status).toBe(401)
})

it('keeps owner identities independent and protects every owner from revocation', async () => {
  const secondId = '5678'
  const { login, get, post } = fixture(ownerId, secondId)
  const [first, second] = await Promise.all([login(ownerId), login(secondId)])
  const store = orm(db)
  await store.insert(administrators).values({ telegram_user_id: BigInt(secondId) })
  try {
    for (const [cookie, id] of [
      [first, ownerId],
      [second, secondId],
    ]) {
      expect(await (await get('/auth/session', cookie)).json()).toEqual({
        mode: 'telegram',
        account: { role: 'owner', userId: id },
      })
      expect(await (await get('/admins', cookie)).json()).toEqual({
        ownerIds: [ownerId, secondId],
        adminIds: [],
        profiles: [
          { userId: ownerId, displayName: 'Owner 1234' },
          { userId: secondId, displayName: 'Owner 5678' },
        ],
      })
      for (const userId of [ownerId, secondId]) {
        expect((await post('/admins/revoke', cookie, { userId })).status).toBe(409)
      }
      expect((await get('/usage', cookie)).status).toBe(200)
    }

    const reduced = fixture(ownerId)
    expect((await reduced.get('/admins', second)).status).toBe(401)
    expect((await reduced.get('/admins', first)).status).toBe(200)
    await reduced.login(secondId, 403)
    expect((await post('/auth/logout', first)).status).toBe(200)
    expect((await get('/admins', first)).status).toBe(401)
    expect((await get('/admins', second)).status).toBe(200)
  } finally {
    await store.delete(administrators).where(eq(administrators.telegram_user_id, BigInt(secondId)))
  }
})

it('validates roster membership even without a Telegram profile provider', async () => {
  const { login, get } = fixture()
  const owner = await login(ownerId)
  const path = '/admins/profile?userId='
  expect((await get(path + '1234&file_id=secret', owner)).status).toBe(400)
  expect((await get(path + '-1234', owner)).status).toBe(400)
  expect((await get(path + '1001', owner)).status).toBe(404)
  const response = await get(path + ownerId, owner)
  expect(response.headers.get('Cache-Control')).toBe('no-store')
  expect(await response.json()).toEqual({ displayName: null, username: null, photo: null })
})

it('limits the session to the configured owner and ends the live stream on logout', async () => {
  const { post, get, login, app } = fixture()
  const owner = await login(ownerId)
  expect(await (await get('/auth/session', owner)).json()).toEqual({
    mode: 'telegram',
    account: { role: 'owner', userId: ownerId },
  })
  const other = fixture()
  expect((await other.get('/stickers', owner)).status).toBe(200)
  expect((await fixture('7777').get('/stickers', owner)).status).toBe(401)
  for (const path of [
    '/docs',
    '/openapi.json',
    '/swagger-ui.css',
    '/swagger-ui-bundle.js',
    '/usage',
  ]) {
    const result = await get(path, owner)
    expect(result.status, path).toBe(200)
    expect(result.headers.get('Cache-Control')).toBe('no-store')
  }
  for (const headers of [
    new Headers({ cookie: owner }),
    new Headers({ cookie: owner, origin: 'https://invalid.example' }),
  ]) {
    const response = await app.request(origin + '/auth/logout', { method: 'POST', headers })
    expect(response.status).toBe(403)
  }
  const stream = await get('/jobs/events', owner)
  expect(stream.status).toBe(200)
  const reader = stream.body!.getReader()
  expect(new TextDecoder().decode((await reader.read()).value)).toContain('data: refresh')
  const logout = await post('/auth/logout', owner)
  expect(logout.status).toBe(200)
  const cleared = logout.headers.getSetCookie()
  for (const name of ['dashboard_session', 'dashboard_login']) {
    expect(cleared.some((item) => item.startsWith(name + '=') && item.includes('Max-Age=0'))).toBe(
      true,
    )
  }
  expect((await reader.read()).done).toBe(true)
  expect((await other.get('/jobs', owner)).status).toBe(401)
})

it('rejects an expired owner cookie even when the browser resends it', async () => {
  const { login, get } = fixture()
  const owner = await login(ownerId)
  await orm(db)
    .update(dashboardSessions)
    .set({ expires_at: new Date(0) })
    .where(eq(dashboardSessions.telegram_user_id, BigInt(ownerId)))
  expect((await get('/stickers', owner)).status).toBe(401)
})
