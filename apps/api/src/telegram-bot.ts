import { createRuntime } from './bootstrap.js'
import { createAssets } from './catalog/assets.js'
import { provider } from './platform/provider.js'
import { database } from './platform/db.js'
import { createTelegramClient, TelegramApiError } from './platform/telegram/client.js'
import { telegramOwnerIds } from './platform/telegram/owners.js'
import { deleteExpiredSearchTurns } from './repositories/telegram-search-store.js'
import { scheduleSearchTurnCleanup } from './services/search-turn-cleanup.js'
import { runTelegramBot } from './services/telegram-bot.js'
import { createBotHandlers } from './telegram-runtime.js'

const ownerIds = telegramOwnerIds(process.env)
const token = process.env.TELEGRAM_BOT_TOKEN?.trim()
if (!token) {
  console.error('Set TELEGRAM_BOT_TOKEN in .env before starting the Telegram bot.')
  process.exit(1)
}

const stop = new AbortController()
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => stop.abort())

const db = await database().catch(() => {
  console.error('Check DATABASE_URL in .env and run pnpm db:check after pnpm db:migrate.')
  process.exit(1)
})

let running: Promise<void> | undefined
try {
  const client = createTelegramClient(token)
  const { username, supports_inline_queries } = await client.getMe(stop.signal)
  if (process.argv.includes('--enable-inline') && !supports_inline_queries) {
    await client.enableInlineSearch(stop.signal)
    console.log('Telegram inline mode is enabled.')
  }
  console.log(`Stickoji Telegram bot: https://t.me/${username}`)
  let localWorker: ReturnType<typeof createRuntime>['worker'] | undefined
  const handlers = createBotHandlers(db, {
    client,
    username,
    ownerIds,
    signal: stop.signal,
    env: process.env,
    analysis: {
      hosted: false,
      async deliver() {
        // The poller starts a local consumer only after a confirmed submission.
        if (!localWorker) {
          localWorker = createRuntime(db, createAssets('.local/assets'), provider, {
            client,
          }).worker
          running = localWorker.run(stop.signal)
        } else localWorker.wake()
      },
    },
  })
  scheduleSearchTurnCleanup(() => deleteExpiredSearchTurns(db), stop.signal)
  await runTelegramBot(client, stop.signal, handlers)
} catch (error) {
  if (!stop.signal.aborted) {
    if (error instanceof TelegramApiError && error.statusCode === 409) {
      console.error('Telegram polling conflicts with a webhook or another bot process.')
    } else {
      console.error('Could not run the Telegram bot. Check the bot token and network connection.')
    }
    process.exitCode = 1
  }
} finally {
  stop.abort()
  await running
  await db.end()
}
