import { z, type OpenAPIHono } from '@hono/zod-openapi'
import { deleteCookie, getCookie, getSignedCookie, setCookie, setSignedCookie } from 'hono/cookie'
import { telegramUserId as userId } from '../../platform/telegram/owners.js'
import { TelegramLoginError } from '../../platform/telegram/login.js'
import { auditActor } from '../../platform/audit-actor.js'
import type { AuditService } from '../../services/audit.js'
import { registerAuditRoutes } from './audit-routes.js'
import { sessionSeconds, type AccessService } from '../../services/access.js'
import { byId, failure, none, ok } from '../schemas.js'
import { hostedGuard } from './hosted-guard.js'
import { createJsonRoutes, json } from './json-routes.js'

declare module 'hono' {
  interface ContextVariableMap {
    onSessionEnd?: (close: () => void) => () => void
  }
}

const sessionCookie = 'dashboard_session'
const loginCookie = 'dashboard_login'
const loginSeconds = 600
const account = z.object({ userId, role: z.enum(['owner', 'admin']) })
const profileQuery = z.object({ userId }).strict()
const profile = z.object({
  displayName: z.string().nullable(),
  username: z.string().nullable(),
  photo: z.string().startsWith('data:image/jpeg;base64,').nullable(),
})
const invitation = byId.extend({ expiresAt: z.iso.datetime() })
const session = z.object({ mode: z.enum(['local', 'telegram']), account: account.nullable() })
const loginNext = z.literal('collections').optional()
const proof = z.object({
  state: z.string(),
  nonce: z.string(),
  verifier: z.string(),
  expiresAt: z.number(),
  next: loginNext,
})

export function registerAccessRoutes(
  app: OpenAPIHono,
  audit: AuditService,
  access?: AccessService,
) {
  const routes = createJsonRoutes(app)
  const cookie = {
    httpOnly: true,
    secure: access?.origin.startsWith('https:') ?? false,
    sameSite: 'Lax' as const,
    path: '/',
  }
  const denied = { description: 'Access denied', content: json(failure) }
  const redirect = { 302: { description: 'Redirect' }, 403: denied }

  app.use('*', async (c, next) => {
    if (access || c.req.path.startsWith('/auth/')) c.header('Cache-Control', 'no-store')
    if (access && c.req.method !== 'GET' && c.req.method !== 'HEAD') {
      const origin = c.req.header('origin')
      if (!origin || origin !== new URL(c.req.url).origin)
        return c.json({ error: 'Same-origin request required.' }, 403)
    }
    await next()
    if (access) c.header('Cache-Control', 'no-store')
  })

  app.openAPIRegistry.registerPath({
    method: 'get',
    path: '/auth/session',
    summary: 'Read dashboard sign-in status',
    responses: { 200: { description: 'Session', content: json(session) } },
  })
  app.get('/auth/session', async (c) => {
    if (!access) return c.json({ mode: 'local', account: null })
    const current = await access.session(getCookie(c, sessionCookie))
    return c.json({ mode: 'telegram', account: current?.account ?? null })
  })

  app.openAPIRegistry.registerPath({
    method: 'get',
    path: '/auth/login',
    summary: 'Start Telegram dashboard sign-in',
    request: { query: z.object({ next: loginNext }) },
    responses: redirect,
  })
  app.get('/auth/login', async (c) => {
    if (!access) return c.json({ error: 'Telegram login is disabled.' }, 403)
    const next = loginNext.safeParse(c.req.query('next')).data
    // Set the proof cookie on the same host that will receive the callback.
    if (new URL(c.req.url).origin !== access.origin) {
      const login = new URL('/api/auth/login', access.origin)
      if (next) login.searchParams.set('next', next)
      return c.redirect(login.href)
    }
    const { url, proof } = access.begin()
    const value = JSON.stringify({ ...proof, next, expiresAt: Date.now() + loginSeconds * 1000 })
    await setSignedCookie(c, loginCookie, value, access.cookieKey, {
      ...cookie,
      maxAge: loginSeconds,
    })
    return c.redirect(url)
  })

  app.openAPIRegistry.registerPath({
    method: 'get',
    path: '/auth/callback',
    summary: 'Complete Telegram sign-in',
    request: { query: z.object({ state: z.string(), code: z.string() }) },
    responses: { ...redirect, 400: denied, 502: denied },
  })
  app.get('/auth/callback', async (c) => {
    if (!access) return c.json({ error: 'Telegram login is disabled.' }, 403)
    c.header('Referrer-Policy', 'no-referrer')
    // Browser navigations return to the sign-in page without passing on credentials.
    function loginFailure(status: 400 | 403 | 502, error: string) {
      if (!c.req.header('accept')?.includes('text/html')) return c.json({ error }, status)
      if (status === 403) return c.redirect('/?login=denied')
      return c.redirect('/?login=failed')
    }
    const saved = await getSignedCookie(c, access.cookieKey, loginCookie)
    const parsed = proof.safeParse(saved && JSON.parse(saved))
    const { code, state } = c.req.query()
    if (
      !code ||
      !parsed.success ||
      state !== parsed.data.state ||
      Date.now() >= parsed.data.expiresAt
    ) {
      if (access.hosted) console.warn('Dashboard login failed: challenge')
      return loginFailure(400, 'Sign-in expired or invalid. Start again.')
    }
    // An older tab must not clear the proof for a newer sign-in attempt.
    deleteCookie(c, loginCookie, cookie)
    const token = await access.finish(code, parsed.data).catch((error) => {
      if (!access.hosted) return
      let stage = 'session'
      if (error instanceof TelegramLoginError) stage = error.stage
      console.warn('Dashboard login failed: ' + stage)
    })
    if (token === undefined) return loginFailure(502, 'Sign-in failed. Try again.')
    if (!token) return loginFailure(403, 'This account does not have dashboard access.')
    setCookie(c, sessionCookie, token, { ...cookie, maxAge: sessionSeconds })
    if (parsed.data.next === 'collections') return c.redirect(access.origin + '/#/collections')
    return c.redirect(access.origin + '/')
  })

  app.openAPIRegistry.registerPath({
    method: 'post',
    path: '/auth/logout',
    summary: 'End this dashboard session',
    responses: { 200: { description: 'Signed out', content: json(ok) }, 403: denied },
  })
  app.post('/auth/logout', async (c) => {
    const token = getCookie(c, sessionCookie)
    if (access && token) await access.logout(token)
    deleteCookie(c, sessionCookie, cookie)
    deleteCookie(c, loginCookie, cookie)
    return c.json({ ok: true })
  })

  // Protect every remaining route, including media, streams, Swagger and the schema.
  app.use('*', async (c, next) => {
    if (!access) {
      if (['/admins', '/audit', '/openai-keys'].some((path) => c.req.path.startsWith(path)))
        return c.json({ error: 'Telegram login is disabled.' }, 403)
      return next()
    }
    const current = await access.session(getCookie(c, sessionCookie))
    if (!current) return c.json({ error: 'Sign in with Telegram.' }, 401)
    // A tab names the account it shows. Another tab can have replaced the shared cookie since.
    const shown = c.req.header('x-dashboard-account')
    if (shown && shown !== current.account.userId)
      return c.json({ error: 'Signed in with another account.' }, 403)
    c.set('onSessionEnd', current.onEnd)
    await auditActor.run(current.actor, next)
  })

  if (access?.hosted) app.use('*', hostedGuard(access.hosted, access.hostedAnalysis))
  registerAuditRoutes(app, audit)
  routes.get(
    '/admins',
    'List owners and administrators',
    z.object({
      ownerIds: z.array(userId),
      adminIds: z.array(userId),
      profiles: z.array(z.object({ userId, displayName: z.string().nullable() })).optional(),
    }),
    () => access!.list(),
  )
  app.openAPIRegistry.registerPath({
    method: 'get',
    path: '/admins/profile',
    summary: 'Look up the current Telegram profile of an owner or admin',
    request: { query: profileQuery },
    responses: {
      200: { description: 'Available profile fields', content: json(profile) },
      400: { description: 'Invalid account', content: json(failure) },
      401: denied,
      403: denied,
      404: { description: 'Account not on the roster', content: json(failure) },
    },
  })
  app.get('/admins/profile', async (c) => {
    const parsed = profileQuery.safeParse(c.req.query())
    if (!parsed.success) return c.json({ error: 'Invalid account.' }, 400)
    const result = await access!.profile(parsed.data.userId)
    if (!result) return c.json({ error: 'Account not on the roster.' }, 404)
    return c.json(profile.parse(result))
  })
  routes.action(
    '/admins/revoke',
    'Revoke dashboard and Telegram administrator access',
    z.object({ userId }).strict(),
    ok,
    (input) => access!.revoke(input.userId),
  )
  routes.get(
    '/admins/invitations',
    'List pending admin invitations without usable links',
    z.array(invitation),
    () => access!.pendingInvitations(),
  )
  routes.action(
    '/admins/invitations/create',
    'Create a single-use admin invitation valid for 24 hours',
    none.strict(),
    invitation.extend({ link: z.url() }),
    () => access!.createInvitation(),
  )
  routes.action(
    '/admins/invitations/revoke',
    'Cancel a pending admin invitation',
    byId.strict(),
    ok,
    ({ id }) => access!.revokeInvitation(id),
  )
}
