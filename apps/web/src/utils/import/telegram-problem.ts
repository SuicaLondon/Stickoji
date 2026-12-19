import { ApiError } from '../../api/client'

export type TelegramStep = 'preview' | 'confirm'

export type TelegramProblem =
  | 'invalidLink'
  | 'notFound'
  | 'expired'
  | 'unsupported'
  | 'unavailable'
  | 'download'
  | 'notConfigured'

// What each API status means at each step. A 404 is an unknown set while previewing, but an
// expired preview while confirming; a 502 is the set request or a sticker download.
const problems: Record<TelegramStep, Partial<Record<number, TelegramProblem>>> = {
  preview: {
    400: 'invalidLink',
    404: 'notFound',
    409: 'unsupported',
    502: 'unavailable',
    503: 'notConfigured',
  },
  confirm: { 404: 'expired', 409: 'unsupported', 502: 'download', 503: 'notConfigured' },
}

// A Telegram-specific explanation, or undefined for failures the shared API messages cover.
export function telegramProblem(step: TelegramStep, error: unknown) {
  if (!(error instanceof ApiError)) return undefined
  return problems[step][error.status]
}
