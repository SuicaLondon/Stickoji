import { createReviewService } from './services/reviews.js'
import { createAccessRepository } from './repositories/access-store.js'
import { createAuditRepository } from './repositories/audit-store.js'
import { createAuditService } from './services/audit.js'
import { createAccessService, type AccessOptions } from './services/access.js'
import { createReviewRepository } from './repositories/review-store.js'
import type { Pool } from 'pg'
import { createAssets } from './catalog/sticker-assets.js'
import { createApp } from './http/app.js'
import { databaseError } from './platform/db.js'
import type { Provider } from './contracts/inference.js'
import { createAnalysisBatchRepository } from './repositories/analysis-batch-store.js'
import { createAnalysisBatchService } from './services/analysis-batch.js'
import { createContextRepository } from './repositories/context-store.js'
import { createImportRepository } from './repositories/import-store.js'
import { createCharacterRepository } from './repositories/character-store.js'
import { createCharacterService } from './services/characters.js'
import { createJobRepository } from './repositories/job-store.js'
import { createLibraryRepository } from './repositories/library-store.js'
import { createFileLookup } from './repositories/media-store.js'
import { createSearchRepository } from './repositories/search-store.js'
import { createOpenAIKeyRepository } from './repositories/openai-key-store.js'
import { createUsageRepository } from './repositories/usage-store.js'
import { createSearchService } from './services/discovery.js'
import { createJobService } from './services/jobs.js'
import { createJobWorker } from './services/job-worker.js'
import { createDelivery } from './services/hosted-analysis.js'
import { createLibraryService } from './services/library.js'
import { createMediaService } from './services/media.js'
import { createTelegramAssetStorage } from './services/telegram-assets.js'
import {
  createTelegramImportService,
  type TelegramIntakeOptions,
} from './services/telegram-imports.js'
import { createUsageService } from './services/usage.js'
import { createOpenAIAccounts, type OpenAIConfig } from './services/openai-dispatch.js'

export function createRuntime(
  db: Pool,
  legacy: ReturnType<typeof createAssets>,
  provider: Provider,
  telegram?: TelegramIntakeOptions,
  access?: AccessOptions,
  openAI?: OpenAIConfig,
) {
  let assets = legacy
  let telegramImports
  if (telegram) {
    assets = createAssets(
      createTelegramAssetStorage(
        createFileLookup(db),
        telegram.client,
        legacy,
        telegram.previewScope,
      ),
      legacy.decodeAnimation,
    )
    telegramImports = createTelegramImportService(
      createImportRepository(db, telegram.previewScope),
      telegram,
    )
  }
  // A hosted request must never inherit credentials from a local server or preview.
  let credentials: OpenAIConfig = process.env
  if (access?.hosted) credentials = {}
  if (access?.hosted === 'production' && openAI) credentials = openAI
  const { keys, dispatch } = createOpenAIAccounts(createOpenAIKeyRepository(db), credentials)
  const ledger = createUsageRepository(db, { recoverPendingOnRead: access?.hosted !== 'preview' })
  const usage = createUsageService(ledger, dispatch)
  const hosted = access?.hosted === 'production' && !!access.sendAnalysis
  const repository = createJobRepository(db, { hosted })
  let deliver
  if (hosted && access.sendAnalysis) deliver = createDelivery(repository, access.sendAnalysis)
  const jobs = createJobService(
    repository,
    createContextRepository(db),
    provider,
    assets.frames,
    dispatch,
    deliver,
  )
  const worker = createJobWorker(jobs.runNext, repository.nextDelay)
  const { afterChange } = worker
  const characters = createCharacterService(
    createCharacterRepository(db),
    ledger,
    provider,
    dispatch,
  )
  const library = createLibraryService(createLibraryRepository(db))
  const reviews = createReviewService(createReviewRepository(db, { hosted }), deliver)
  const batch = createAnalysisBatchService(createAnalysisBatchRepository(db, { hosted }), deliver)
  const search = createSearchService(createSearchRepository(db), usage, provider)
  const app = createApp(
    {
      audit: createAuditService(createAuditRepository(db)),
      keys,
      wake: worker.wake,
      telegramImports,
      subscribeToJobs: worker.subscribe,
      characters: { ...characters, generate: afterChange(characters.generate) },
      library: { ...library, updateContext: afterChange(library.updateContext) },
      jobs: {
        ...jobs,
        enqueue: afterChange(jobs.enqueue),
        retry: afterChange(jobs.retry),
        retryBatch: afterChange(jobs.retryBatch),
      },
      reviews: { ...reviews, submit: afterChange(reviews.submit) },
      analysisBatch: { ...batch, confirm: afterChange(batch.confirm) },
      media: createMediaService(assets),
      search,
      usage: {
        ...usage,
        configure: afterChange(usage.configure),
        reconcile: afterChange(usage.reconcile),
      },
    },
    databaseError,
    access && createAccessService(createAccessRepository(db, access.ownerIds), access),
  )
  return { app, worker, runNext: jobs.runNext, search }
}
