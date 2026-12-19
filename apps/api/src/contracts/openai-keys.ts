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
  select(id: string): Promise<string>
  report(id: string, error: KeyError): Promise<void>
}
