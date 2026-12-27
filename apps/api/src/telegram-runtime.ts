import type { Pool } from 'pg'
import { databaseError } from './platform/db.js'
import { createTelegramAdmin } from './services/telegram-admin.js'
import { createAdminCatalog } from './services/telegram-admin-catalog.js'
import { createAdminAnalysis, isAnalysisAction } from './services/telegram-admin-analysis.js'
import type { createTelegramClient } from './platform/telegram/client.js'
import type { createTelegramBotState } from './repositories/telegram-bot-state.js'
import { createAccessRepository } from './repositories/access-store.js'
import { createImportRepository, listImportCollections } from './repositories/import-store.js'
import { createSubscriptionRepository } from './repositories/subscription-store.js'
import { createTelegramSearchRepository } from './repositories/telegram-search-store.js'
import { createAdminInvitations } from './services/admin-invitations.js'
import type { Deliver } from './services/hosted-analysis.js'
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
import { createOpenAIAccounts, type OpenAIConfig } from './services/openai-dispatch.js'

type BotOptions = {
  client: ReturnType<typeof createTelegramClient>
  username: string
  ownerIds: ReadonlySet<string>
  dashboardOrigin?: string
  signal: AbortSignal
  env: OpenAIConfig
  analysis: { hosted: boolean; deliver: Deliver }
  state?: ReturnType<typeof createTelegramBotState>
}

export function createBotHandlers(
  db: Pool,
  { client, username, ownerIds, dashboardOrigin, signal, env, state, analysis }: BotOptions,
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
  const catalog = createAdminCatalog(db)
  const review = createAdminAnalysis(db, analysis)
  const handleAdmin = createTelegramAdmin(
    client,
    {
      ownerIds,
      username,
      adminGrant: access.adminGrant,
      prompts: state?.administration,
      databaseError,
      execute(action, grant) {
        if (isAnalysisAction(action)) return review(action, grant)
        return catalog(action, grant)
      },
    },
    signal,
  )
  const handleImport = createTelegramBotImport(
    client,
    {
      ownerIds,
      adminGrant: access.adminGrant,
      dashboardOrigin,
      imports: state?.imports,
      manageSets: true,
      username,
      listCollections: () => listImportCollections(db),
      importIntoCollection,
    },
    signal,
  )
  const inline = createTelegramInlineSearch(client, search, signal, privateSearch.continuePrivately)
  return { handleAdmin, handleCollections, handleImport, inline, privateSearch }
}
