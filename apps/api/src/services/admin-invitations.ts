import { createHash, randomBytes } from 'node:crypto'
import { failure, success } from '../contracts/result.js'
import type { AccessRepository } from '../repositories/access-store.js'

export const invitationPrefix = 'invite_'

function digest(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

export function createAdminInvitations(store: AccessRepository, ownerIds: ReadonlySet<string>) {
  async function create(botUsername: () => Promise<string>) {
    const username = await botUsername().catch(() => undefined)
    if (!username) return failure('bot-unavailable')
    const token = randomBytes(32).toString('base64url')
    const invitation = await store.createInvitation(digest(token))
    return success({
      ...invitation,
      link: `https://t.me/${username}?start=${invitationPrefix}${token}`,
    })
  }

  async function revoke(id: string) {
    if (!(await store.revokeInvitation(id))) return failure('conflict')
    return success({ ok: true })
  }

  async function redeem(userId: string, token: string) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
      await store.logClaim(userId, 'denied')
      return 'unavailable' as const
    }
    if (ownerIds.has(userId) || (await store.adminGrant(userId))) {
      await store.logClaim(userId, 'skipped')
      return 'already' as const
    }
    return store.claimInvitation(digest(token), userId)
  }

  return { create, revoke, redeem }
}
