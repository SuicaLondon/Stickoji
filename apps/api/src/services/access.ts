import { createHmac, randomBytes } from 'node:crypto'
import { EventEmitter } from 'node:events'
import type { AccessRepository } from '../repositories/access-store.js'
import type { DashboardActor, Identity } from '../platform/audit-actor.js'
import { failure, success } from '../contracts/result.js'
import { createAdminInvitations } from './admin-invitations.js'

export type LoginProof = { state: string; nonce: string; verifier: string }
export type AccessOptions = {
  hosted?: 'preview' | 'production'
  sendAnalysis?: (jobId: string) => Promise<void>
  ownerIds: ReadonlySet<string>
  botUsername: () => Promise<string>
  botProfile?: (
    userId: string,
    signal: AbortSignal,
  ) => Promise<{ displayName: string | null; username: string | null; photo: string | null }>
  origin: string
  cookieKey: string
  login: {
    authorize(proof: LoginProof): string
    exchange(code: string, proof: LoginProof): Promise<Identity>
  }
}

const secret = () => randomBytes(32).toString('base64url')
const adminPrefix = 'admin.'
const grantPrefix = (grantId: string) => `${adminPrefix}${grantId}.`
export const sessionSeconds = 12 * 60 * 60

export function createAccessService(store: AccessRepository, options: AccessOptions) {
  const { ownerIds, login, origin, cookieKey } = options
  const logouts = new EventEmitter()
  const invitations = createAdminInvitations(store, ownerIds)

  // Keep existing owner sessions valid. Changing a token's role changes its lookup key.
  function sessionKey(token: string) {
    let role: 'owner' | 'admin' = 'owner'
    if (token.startsWith(adminPrefix)) role = 'admin'
    const key = createHmac('sha256', cookieKey).update(`${role}-session:${token}`).digest('hex')
    return { key, role }
  }

  function begin() {
    const proof = { state: secret(), nonce: secret(), verifier: secret() }
    return { proof, url: login.authorize(proof) }
  }

  async function finish(code: string, proof: LoginProof) {
    const identity = await login.exchange(code, proof)
    let token = secret()
    if (!ownerIds.has(identity.userId)) {
      if (options.hosted !== 'production') return null
      const grant = await store.adminGrant(identity.userId)
      if (!grant) return null
      token = grantPrefix(grant) + token
    }
    await store.open(sessionKey(token).key, identity, new Date(Date.now() + sessionSeconds * 1000))
    return token
  }

  async function session(token?: string) {
    if (!token) return null
    const { key, role } = sessionKey(token)
    if (role === 'admin' && options.hosted !== 'production') return null
    const current = await store.findSession(key, role)
    if (!current) return null
    const { userId, displayName, expiry, grant } = current
    let actor: DashboardActor
    if (role === 'admin') {
      // A new invitation must never revive a previous grant's cookie, even if login raced revoke.
      if (!grant || !token.startsWith(grantPrefix(grant))) return null
      actor = { source: 'dashboard', role, userId, displayName, grantId: grant }
    } else {
      actor = { source: 'dashboard', role, userId, displayName }
    }

    // Only a long-lived response needs a timer. No background database checks.
    const onEnd = (close: () => void) => {
      const timer = setTimeout(close, expiry.getTime() - Date.now())
      logouts.once(key, close)
      return () => {
        clearTimeout(timer)
        logouts.off(key, close)
      }
    }

    return { account: { userId, role }, actor, onEnd }
  }

  async function logout(token: string) {
    const { key } = sessionKey(token)
    await store.close(key)
    logouts.emit(key)
  }

  async function revoke(userId: string) {
    if (ownerIds.has(userId)) return failure('conflict')
    await store.revoke(userId)
    return success({ ok: true })
  }

  async function list() {
    const adminIds = await store.list()
    const profiles = await store.profiles([...ownerIds, ...adminIds])
    return { ownerIds: [...ownerIds], adminIds, profiles }
  }

  // Live Telegram data is optional. Never turn this into an arbitrary account lookup.
  async function profile(userId: string) {
    if (!ownerIds.has(userId) && !(await store.adminGrant(userId))) return null
    const unavailable = { displayName: null, username: null, photo: null }
    if (!options.botProfile) return unavailable
    return options.botProfile(userId, AbortSignal.timeout(3000)).catch(() => unavailable)
  }

  return {
    origin,
    cookieKey,
    hosted: options.hosted,
    hostedAnalysis: options.hosted === 'production' && !!options.sendAnalysis,
    begin,
    finish,
    session,
    list,
    profile,
    revoke,
    logout,
    pendingInvitations: store.pendingInvitations,
    createInvitation: () => invitations.create(options.botUsername),
    revokeInvitation: invitations.revoke,
  }
}

export type AccessService = ReturnType<typeof createAccessService>
