import { createHmac } from 'node:crypto'
import { createTelegramClient } from './telegram/client.js'
import { createTelegramLogin } from './telegram/login.js'
import { telegramOwnerIds } from './telegram/owners.js'
import type { AccessOptions } from '../services/access.js'

function loginOptions(env: NodeJS.ProcessEnv, origin: string, clientId?: string) {
  const clientSecret = env.TELEGRAM_LOGIN_SECRET?.trim()
  const ownerIds = telegramOwnerIds(env)
  if (!clientSecret || !clientId || !/^[1-9]\d*$/.test(clientId) || !ownerIds.size) {
    throw new Error(
      'Telegram login requires a client ID, at least one owner ID and a login secret.',
    )
  }
  return {
    ownerIds,
    origin,
    cookieKey: createHmac('sha256', clientSecret).update('dashboard-login').digest('hex'),
    login: createTelegramLogin({
      clientId,
      clientSecret,
      redirectUri: origin + '/api/auth/callback',
    }),
  }
}

export function dashboardAccess(env: NodeJS.ProcessEnv): AccessOptions | undefined {
  if (!env.TELEGRAM_LOGIN_SECRET?.trim() && !env.VERCEL && env.NODE_ENV !== 'production') return
  const token = env.TELEGRAM_BOT_TOKEN?.trim()
  if (!token) throw new Error('Telegram login requires a bot token.')
  const clientId = token.match(/^([1-9]\d*):.+$/)?.[1]
  const bot = createTelegramClient(token)
  return {
    ...loginOptions(env, 'http://127.0.0.1:5173', clientId),
    botUsername: async () => (await bot.getMe()).username,
  }
}

// Preview sign-in only needs the public client ID and a dedicated login secret.
export function previewAccess(env: NodeJS.ProcessEnv): AccessOptions {
  const origin = env.DASHBOARD_ORIGIN?.trim()
  const url = URL.parse(origin ?? '')
  if (env.VERCEL_ENV !== 'preview' || !url || url.protocol !== 'https:' || url.origin !== origin)
    throw new Error('Set a fixed HTTPS origin for the preview deployment.')
  if (!env.TELEGRAM_OWNER_IDS?.trim())
    throw new Error('Set TELEGRAM_OWNER_IDS explicitly for the preview deployment.')
  if (
    env.OPENAI_API_KEY ||
    env.OPENAI_KEY_ENCRYPTION_KEY ||
    env.TELEGRAM_BOT_TOKEN ||
    env.DATABASE_URL_UNPOOLED
  )
    throw new Error('Remove private worker and migration credentials from the preview.')
  return {
    ...loginOptions(env, url.origin, env.TELEGRAM_CLIENT_ID?.trim()),
    async botUsername() {
      throw new Error('Bot administration is disabled in preview.')
    },
  }
}
