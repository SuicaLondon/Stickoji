export type FailureReason =
  | 'not-found'
  | 'conflict'
  | 'budget'
  | 'provider'
  | 'bot-unavailable'
  | 'invalid-identity'
  | 'still-motion'
  | 'analysis-size'

export type Result<T, E extends string = FailureReason> =
  { ok: true; value: T } | { ok: false; reason: E }

export function success<T>(value: T): { ok: true; value: T } {
  return { ok: true, value }
}

export function failure<E extends string>(reason: E): { ok: false; reason: E } {
  return { ok: false, reason }
}
