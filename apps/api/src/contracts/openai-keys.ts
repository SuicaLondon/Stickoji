export const keyErrorCodes = [
  'invalid',
  'quota',
  'rate-limit',
  'uncertain',
  'rejected',
  'unavailable',
] as const

export type KeyError = (typeof keyErrorCodes)[number]

export type KeySummary = {
  id: string
  suffix: string
  priority: number
  enabled: boolean
  deleted: boolean
  lastError: KeyError | null
  lastErrorAt: string | null
  calls: number
  cost: number
  reserved: number
  inputTokens: number
  outputTokens: number
}

export type KeySource = {
  candidates(): Promise<string[]>
  // Only a confirmed inactive candidate returns null. Lookup errors must stop dispatch.
  select(id: string): Promise<string | null>
  report(id: string, error: KeyError): Promise<void>
}
