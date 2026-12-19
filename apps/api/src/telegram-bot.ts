import { database } from './platform/db.js'
import { createTelegramClient, TelegramApiError } from './platform/telegram/client.js'
import { telegramOwnerIds } from './platform/telegram/owners.js'
import { createAccessRepository } from './repositories/access-store.js'
import { createImportRepository } from './repositories/import-store.js'
import { createLibraryRepository } from './repositories/library-store.js'
import { createSubscriptionRepository } from './repositories/subscription-store.js'
import {
  createTelegramSearchRepository,
  deleteExpiredSearchTurns,
} from './repositories/telegram-search-store.js'
import { createAdminInvitations } from './services/admin-invitations.js'
import { scheduleSearchTurnCleanup } from './services/search-turn-cleanup.js'
import { runTelegramBot } from './services/telegram-bot.js'
import { createTelegramBotImport } from './services/telegram-bot-import.js'
import { createTelegramCollections } from './services/telegram-collections.js'
import { createTelegramImportService } from './services/telegram-imports.js'
import { createTelegramInlineSearch } from './services/telegram-inline-search.js'
import { createTelegramPrivateSearch } from './services/telegram-private-search.js'
import { createSearchService } from './services/discovery.js'
import { createUsageService } from './services/usage.js'
import { createOpenAIKeyRepository } from './repositories/openai-key-store.js'
import { createUsageRepository } from './repositories/usage-store.js'
import { createSearchRepository } from './repositories/search-store.js'
import { provider } from './platform/provider.js'
import { createOpenAIAccounts } from './services/openai-dispatch.js'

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

try {
  const client = createTelegramClient(token)
  const { username, supports_inline_queries } = await client.getMe(stop.signal)
  if (process.argv.includes('--enable-inline') && !supports_inline_queries) {
    await client.enableInlineSearch(stop.signal)
    console.log('Telegram inline mode is enabled.')
  }
  console.log(`Sticko Telegram bot: https://t.me/${username}`)
  const access = createAccessRepository(db, ownerIds)
  const invitations = createAdminInvitations(access, ownerIds)
  const subscriptions = createSubscriptionRepository(db)
  const { dispatch } = createOpenAIAccounts(createOpenAIKeyRepository(db), process.env)
  const usage = createUsageService(createUsageRepository(db), dispatch)
  const search = {
    listCollections: subscriptions.listCollections,
    ...createTelegramSearchRepository(db),
  }
  const privateSearch = createTelegramPrivateSearch(
    client,
    {
      ...search,
      username,
      agentFor: (userId) =>
        createSearchService(createSearchRepository(db, userId), usage, provider).privateTurn,
    },
    stop.signal,
  )
  const handleCollections = createTelegramCollections(
    client,
    subscriptions,
    username,
    stop.signal,
    privateSearch,
    invitations.redeem,
  )
  const { listCollections } = createLibraryRepository(db)
  const { importIntoCollection } = createTelegramImportService(createImportRepository(db), {
    client,
  })
  const handleImport = createTelegramBotImport(
    client,
    { ownerIds, adminGrant: access.adminGrant, username, listCollections, importIntoCollection },
    stop.signal,
  )
  const inline = createTelegramInlineSearch(
    client,
    search,
    stop.signal,
    privateSearch.continuePrivately,
  )
  scheduleSearchTurnCleanup(() => deleteExpiredSearchTurns(db), stop.signal)
  await runTelegramBot(client, stop.signal, {
    handleCollections,
    handleImport,
    inline,
    privateSearch,
  })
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
  await db.end()
}
