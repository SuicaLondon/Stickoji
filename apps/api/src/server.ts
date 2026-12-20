import { serve } from '@hono/node-server'
import { createRuntime } from './bootstrap.js'
import { createAssets } from './catalog/assets.js'
import { database } from './platform/db.js'
import { dashboardAccess } from './platform/dashboard-access.js'
import { provider } from './platform/provider.js'
import { createTelegramClient } from './platform/telegram/client.js'
import type { TelegramIntakeOptions } from './services/telegram-imports.js'

const walkthrough = process.argv.includes('--walkthrough')
const access = dashboardAccess(process.env)
const telegramToken = process.env.TELEGRAM_BOT_TOKEN?.trim()
let telegram: TelegramIntakeOptions | undefined
if (telegramToken && !walkthrough) {
  telegram = { client: createTelegramClient(telegramToken) }
}
let legacyDirectory = '.local/assets'
if (walkthrough) legacyDirectory = '.local/walkthrough'
const assets = createAssets(legacyDirectory)
const db = await database(walkthrough).catch(() => {
  if (walkthrough) console.error('Check Docker PostgreSQL and the local test credentials.')
  else console.error('Check DATABASE_URL in .env and run pnpm db:check after pnpm db:migrate.')
  process.exit(1)
})
const { app, worker } = createRuntime(db, assets, provider, telegram, access)
const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 4310 }, () =>
  console.log('Stickoji API: http://127.0.0.1:4310/docs'),
)
const stop = new AbortController()
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    stop.abort()
    server.close()
  })
}
await worker.run(stop.signal)
await db.end()
