import { z } from 'zod'

export const telegramUserId = z
  .string()
  .regex(/^[1-9]\d{0,15}$/)
  .refine((value) => Number.isSafeInteger(Number(value)))

export function telegramOwnerIds(env: NodeJS.ProcessEnv): ReadonlySet<string> {
  // A configured list replaces the legacy ID, even when deliberately cleared.
  const list = env.TELEGRAM_OWNER_IDS?.trim()
  const legacy = env.TELEGRAM_ADMIN_ID?.trim()
  if (!(list ?? legacy)) return new Set()
  const ids = list?.split(',').map((id) => id.trim()) ?? [legacy]
  const parsed = z.array(telegramUserId).safeParse(ids)
  if (!parsed.success) {
    throw new Error('Set TELEGRAM_OWNER_IDS to comma-separated numeric Telegram user IDs.')
  }
  return new Set(parsed.data)
}
