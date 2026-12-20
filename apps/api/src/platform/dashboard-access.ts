import { createHmac } from 'node:crypto'
import { auditActor } from './audit-actor.js'
import { createTelegramClient } from './telegram/client.js'
import { createTelegramLogin } from './telegram/login.js'
import { telegramOwnerIds } from './telegram/owners.js'
import type { AccessOptions } from '../services/access.js'
import { hostedOpenAIConfig, type OpenAIConfig } from '../services/openai-dispatch.js'
import type { TelegramIntakeOptions } from '../services/telegram-imports.js'

function loginOptions(
  env: NodeJS.ProcessEnv,
  origin: string,
  clientId?: string,
  cookieScope = 'dashboard-login',
) {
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
    cookieKey: createHmac('sha256', clientSecret).update(cookieScope).digest('hex'),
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
    botProfile: bot.getPrivateProfile,
  }
}

export type HostedDashboardAccess = AccessOptions & {
  hosted: NonNullable<AccessOptions['hosted']>
  telegram?: TelegramIntakeOptions
  openAI?: OpenAIConfig
}

function productionBot(env: NodeJS.ProcessEnv, clientId: string | undefined) {
  const token = env.TELEGRAM_BOT_TOKEN?.trim()
  if (!token) return
  if (env.VERCEL_ENV !== 'production' || !token.startsWith(`${clientId}:`))
    throw new Error('Sticker downloads require the production login bot.')
  return createTelegramClient(token)
}

function dashboardImports(
  bot: ReturnType<typeof createTelegramClient>,
  cookieKey: string,
): TelegramIntakeOptions {
  return {
    analysisEnabled: false,
    previewScope() {
      // A new invitation must not restore access to a previous grant's previews.
      const actor = auditActor.getStore()
      if (actor?.source !== 'dashboard') throw new Error('A dashboard session is required.')
      const scope = createHmac('sha256', cookieKey).update(`import:${actor.userId}`)
      if (actor.role === 'admin') scope.update(`:${actor.grantId}`)
      return scope.digest('hex')
    },
    client: {
      getStickerSet: bot.getStickerSet,
      downloadSticker(fileId, signal) {
        // Share one deadline across getFile and the subsequent download.
        const deadline = AbortSignal.timeout(20_000)
        if (signal) return bot.downloadSticker(fileId, AbortSignal.any([deadline, signal]))
        return bot.downloadSticker(fileId, deadline)
      },
    },
  }
}

export function hostedDashboardAccess(env: NodeJS.ProcessEnv): HostedDashboardAccess {
  if (env.VERCEL_ENV !== 'preview' && env.VERCEL_ENV !== 'production')
    throw new Error('Expected a Vercel preview or production deployment.')
  const origin = env.DASHBOARD_ORIGIN?.trim()
  const url = URL.parse(origin ?? '')
  if (!url || url.protocol !== 'https:' || url.origin !== origin)
    throw new Error('Set a fixed HTTPS origin for the hosted dashboard.')
  if (!env.TELEGRAM_OWNER_IDS?.trim())
    throw new Error('Set TELEGRAM_OWNER_IDS explicitly for the hosted dashboard.')
  if (
    env.VERCEL_ENV === 'preview' &&
    (env.OPENAI_API_KEY || env.OPENAI_KEY_ENCRYPTION_KEY || env.CRON_SECRET)
  )
    throw new Error('Remove OpenAI and scheduler credentials from previews.')
  if (env.DATABASE_URL_UNPOOLED)
    throw new Error('Remove migration credentials from the hosted dashboard.')
  const cookieScope = `dashboard-login:${env.VERCEL_ENV}:${url.origin}`
  const clientId = env.TELEGRAM_CLIENT_ID?.trim()
  const login = loginOptions(env, url.origin, clientId, cookieScope)
  const bot = productionBot(env, clientId)
  return {
    ...login,
    hosted: env.VERCEL_ENV,
    openAI: env.VERCEL_ENV === 'production' ? hostedOpenAIConfig(env) : undefined,
    telegram: bot && dashboardImports(bot, login.cookieKey),
    botProfile: bot?.getPrivateProfile,
    async botUsername() {
      if (!bot) throw new Error('The production bot is unavailable.')
      return (await bot.getMe()).username
    },
  }
}
