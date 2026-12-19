import { AsyncLocalStorage } from 'node:async_hooks'

export type Identity = { userId: string; displayName: string | null }
type Actor = Identity & { source: 'dashboard' | 'telegram' }

// One verified identity per request or update, including concurrent writes on the same pool.
export const auditActor = new AsyncLocalStorage<Actor>()

export function displayName(name?: string | null) {
  const value = name?.replaceAll('\0', '').replace(/\s+/g, ' ').trim()
  if (!value || /invite_|https?:\/\/|\bsk-|\d{5,}:[\w-]+|[\w-]{32,}/i.test(value)) return null
  return value.slice(0, 128)
}
