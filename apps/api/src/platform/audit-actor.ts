import { AsyncLocalStorage } from 'node:async_hooks'

export type Identity = { userId: string; displayName: string | null }
export type DashboardActor = Identity &
  ({ source: 'dashboard'; role: 'owner' } | { source: 'dashboard'; role: 'admin'; grantId: string })
type Actor = DashboardActor | (Identity & { source: 'telegram' })

// One verified identity per request or update, including concurrent writes on the same pool.
export const auditActor = new AsyncLocalStorage<Actor>()

export function dashboardRole() {
  const actor = auditActor.getStore()
  if (actor?.source === 'dashboard') return actor.role
}

export class RevokedGrant extends Error {}

export function dashboardGrant() {
  const actor = auditActor.getStore()
  if (actor?.source === 'dashboard' && actor.role === 'admin')
    return { userId: actor.userId, grantId: actor.grantId }
}

export function displayName(name?: string | null) {
  const value = name?.replaceAll('\0', '').replace(/\s+/g, ' ').trim()
  if (!value || /invite_|https?:\/\/|\bsk-|\d{5,}:[\w-]+|[\w-]{32,}/i.test(value)) return null
  return value.slice(0, 128)
}
