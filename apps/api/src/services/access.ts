import { createHmac, randomBytes } from 'node:crypto'
import { EventEmitter } from 'node:events'
import type { AccessRepository } from '../repositories/access-store.js'
import type { Identity } from '../platform/audit-actor.js'
import { failure, success } from '../contracts/result.js'
import { createAdminInvitations } from './admin-invitations.js'

export type LoginProof = { state: string; nonce: string; verifier: string }
export type AccessOptions = {
  hosted?: 'preview' | 'production'
  sendAnalysis?: (jobId: string) => Promise<void>
  ownerIds: ReadonlySet<string>
  botUsername: () => Promise<string>
  origin: string
  cookieKey: string
  login: {
    authorize(proof: LoginProof): string
    exchange(code: string, proof: LoginProof): Promise<Identity>
  }
}

const secret = () => randomBytes(32).toString('base64url')
export const sessionSeconds = 12 * 60 * 60

export function createAccessService(store: AccessRepository, options: AccessOptions) {
  const { ownerIds, login, origin, cookieKey } = options
  const logouts = new EventEmitter()
  const invitations = createAdminInvitations(store, ownerIds)

  // Keep owner sessions separate from tokens issued by the former shared dashboard.
  function hash(token: string) {
    return createHmac('sha256', cookieKey).update(`owner-session:${token}`).digest('hex')
  }

  function begin() {
    const proof = { state: secret(), nonce: secret(), verifier: secret() }
    return { proof, url: login.authorize(proof) }
  }

  async function finish(code: string, proof: LoginProof) {
    const identity = await login.exchange(code, proof)
    if (!ownerIds.has(identity.userId)) return null
    const token = secret()
    await store.open(hash(token), identity, new Date(Date.now() + sessionSeconds * 1000))
    return token
  }

  async function session(token?: string) {
    if (!token) return null
    const key = hash(token)
    const current = await store.findSession(key)
    if (!current) return null
    const { userId, expiry } = current

    // Only a long-lived response needs a timer. No background database checks.
    const onEnd = (close: () => void) => {
      const timer = setTimeout(close, expiry.getTime() - Date.now())
      logouts.once(key, close)
      return () => {
        clearTimeout(timer)
        logouts.off(key, close)
      }
    }

    return { account: { userId, role: 'owner' as const }, displayName: current.displayName, onEnd }
  }

  async function logout(token: string) {
    const key = hash(token)
    await store.close(key)
    logouts.emit(key)
  }

  async function revoke(userId: string) {
    if (ownerIds.has(userId)) return failure('conflict')
    await store.revoke(userId)
    return success({ ok: true })
  }

  async function list() {
    return { ownerIds: [...ownerIds], adminIds: await store.list() }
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
    revoke,
    logout,
    pendingInvitations: store.pendingInvitations,
    createInvitation: () => invitations.create(options.botUsername),
    revokeInvitation: invitations.revoke,
  }
}

export type AccessService = ReturnType<typeof createAccessService>
