import type { Pool } from 'pg'
import type { createTelegramClient } from './platform/telegram/client.js'
import type { createTelegramBotState } from './repositories/telegram-bot-state.js'
import { createAccessRepository } from './repositories/access-store.js'
import { createImportRepository, listImportCollections } from './repositories/import-store.js'
import { createSubscriptionRepository } from './repositories/subscription-store.js'
import { createTelegramSearchRepository } from './repositories/telegram-search-store.js'
import { createAdminInvitations } from './services/admin-invitations.js'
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

type BotOptions = {
  client: ReturnType<typeof createTelegramClient>
  username: string
  ownerIds: ReadonlySet<string>
  dashboardOrigin?: string
  signal: AbortSignal
  env: NodeJS.ProcessEnv
  state?: ReturnType<typeof createTelegramBotState>
}

export function createBotHandlers(
  db: Pool,
  { client, username, ownerIds, dashboardOrigin, signal, env, state }: BotOptions,
) {
  const access = createAccessRepository(db, ownerIds)
  const invitations = createAdminInvitations(access, ownerIds)
  const subscriptions = createSubscriptionRepository(db)
  const { dispatch } = createOpenAIAccounts(createOpenAIKeyRepository(db), env)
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
      memory: state?.memory,
      agentFor: (userId) =>
        createSearchService(createSearchRepository(db, userId), usage, provider).privateTurn,
    },
    signal,
  )
  const handleCollections = createTelegramCollections(
    client,
    subscriptions,
    username,
    signal,
    privateSearch,
    invitations.redeem,
    dashboardOrigin,
  )
  const { importIntoCollection } = createTelegramImportService(createImportRepository(db), {
    client,
  })
  const handleImport = createTelegramBotImport(
    client,
    {
      ownerIds,
      adminGrant: access.adminGrant,
      dashboardOrigin,
      imports: state?.imports,
      username,
      listCollections: () => listImportCollections(db),
      importIntoCollection,
    },
    signal,
  )
  const inline = createTelegramInlineSearch(client, search, signal, privateSearch.continuePrivately)
  return { handleCollections, handleImport, inline, privateSearch }
}
