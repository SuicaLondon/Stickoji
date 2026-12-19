import { createHmac, timingSafeEqual } from 'node:crypto'

export const webhookPath = '/api/telegram/webhook'
export const cleanupPath = '/api/telegram/cleanup'

// Do not put the bot token in a URL or reuse the webhook header as a storage key.
export function webhookSecret(token: string) {
  return createHmac('sha256', token).update('sticko:telegram-webhook:v1').digest('base64url')
}

export function matchesSecret(input: string | null, expected: string) {
  if (!input || !expected) return false
  const bytes = Buffer.from(input)
  const value = Buffer.from(expected)
  return bytes.length === value.length && timingSafeEqual(bytes, value)
}
