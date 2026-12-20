import { createHmac } from 'node:crypto'
import type { Pool } from 'pg'
import { checkDatabase } from './platform/database-check.js'
import { orm } from './platform/db.js'
import { createTelegramClient, telegramUpdate } from './platform/telegram/client.js'
import { telegramOwnerIds } from './platform/telegram/owners.js'
import {
  cleanupPath,
  matchesSecret,
  webhookPath,
  webhookSecret,
} from './platform/telegram/webhook.js'
import { createTelegramBotState } from './repositories/telegram-bot-state.js'
import { createTelegramUpdates } from './repositories/telegram-updates.js'
import { hostedOpenAIConfig } from './services/openai-dispatch.js'
import { handlePrivateUpdate } from './services/telegram-bot.js'
import { createJobRepository } from './repositories/job-store.js'
import { sendAnalysis } from './platform/analysis-queue.js'
import { createDelivery } from './services/hosted-analysis.js'
import { createBotHandlers } from './telegram-runtime.js'

function reply(status: number) {
  return new Response(null, { status, headers: { 'Cache-Control': 'no-store' } })
}

// Dashboard cookies never authenticate Telegram deliveries or scheduled cleanup.
export function createHostedBot(db: Pool, env: NodeJS.ProcessEnv, send = sendAnalysis) {
  const token = env.TELEGRAM_BOT_TOKEN?.trim() ?? ''
  const origin = env.DASHBOARD_ORIGIN
  const clientId = env.TELEGRAM_CLIENT_ID?.trim()
  const ownerIds = telegramOwnerIds(env)
  if (
    env.VERCEL_ENV !== 'production' ||
    !origin ||
    !origin.startsWith('https://') ||
    !clientId ||
    !token.startsWith(clientId + ':') ||
    !ownerIds.size ||
    !env.TELEGRAM_OWNER_IDS?.trim() ||
    env.DATABASE_URL_UNPOOLED
  )
    throw new Error('Invalid hosted bot configuration.')

  const secret = webhookSecret(token)
  const openAI = hostedOpenAIConfig(env)
  const client = createTelegramClient(token)
  const deliveries = createTelegramUpdates(db)
  const deliver = createDelivery(createJobRepository(db, { hosted: true }), send)
  const state = createTelegramBotState(db, token)
  let username: string | undefined

  async function receive(request: Request) {
    const url = new URL(request.url)
    if (url.pathname === cleanupPath) {
      if (request.method !== 'GET') return reply(405)
      const cron = env.CRON_SECRET?.trim()
      if (!cron || !matchesSecret(request.headers.get('authorization'), 'Bearer ' + cron))
        return reply(401)
      await deliveries.cleanup()
      return reply(204)
    }
    if (url.pathname !== webhookPath || url.origin !== origin) return reply(404)
    if (request.method !== 'POST') return reply(405)
    if (!matchesSecret(request.headers.get('x-telegram-bot-api-secret-token'), secret))
      return reply(401)
    const parsed = telegramUpdate.safeParse(await request.json().catch(() => null))
    if (!parsed.success) return reply(400)
    const update = parsed.data
    const { inline_query: inline, update_id: id, callback_query: callback, message } = update
    if (id === 0 && !inline && !message && !callback) {
      // The operator probes the deployed runtime before asking Telegram to switch.
      await checkDatabase(orm(db))
      if (!env.CRON_SECRET?.trim()) return reply(503)
      return reply(204)
    }
    const from = inline?.from ?? callback?.from ?? message?.from
    if (!from || from.is_bot) return reply(204)
    const chat = callback?.message?.chat ?? message?.chat
    if (!inline && (chat?.type !== 'private' || chat.id !== from.id)) return reply(204)
    const sender = createHmac('sha256', token)
      .update('sticko:sender:' + from.id)
      .digest('base64url')
    const signal = AbortSignal.timeout(270_000)
    const claim = await deliveries.claim(id, sender, !!inline)
    if (claim === 'busy') return reply(503)
    if (claim === 'duplicate') return reply(204)

    // Name lookup has no side effects, so a transient failure can safely be retried.
    if (!inline && !username) {
      try {
        username = (await client.getMe(signal)).username
      } catch {
        await deliveries.release(id, sender)
        return reply(503)
      }
    }

    try {
      const handlers = createBotHandlers(db, {
        client,
        username: username ?? '',
        ownerIds,
        dashboardOrigin: origin,
        signal,
        state,
        env: openAI,
        analysis: { hosted: true, deliver },
      })
      if (inline)
        await handlers.inline.receiveWebhook(inline, () => deliveries.isCurrent(id, sender))
      else await handlePrivateUpdate(update, handlers)
    } catch {
      // A delivery may have already sent a reply, committed an import or reserved a charge.
      // Do not replay those side effects after an uncertain result.
      console.warn('Could not complete an accepted Telegram update.')
    } finally {
      if (!inline) await deliveries.release(id)
    }
    return reply(204)
  }
  return receive
}
