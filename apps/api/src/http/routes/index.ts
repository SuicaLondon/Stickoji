import type { createCharacterService } from '../../services/characters.js'
import { registerCharacterRoutes } from './character-routes.js'
import type { createLibraryService } from '../../services/library.js'
import type { createReviewService } from '../../services/reviews.js'
import type { createJobService } from '../../services/jobs.js'
import type { createAnalysisBatchService } from '../../services/analysis-batch.js'
import type { createUsageService } from '../../services/usage.js'
import type { createMediaService } from '../../services/media.js'
import type { createSearchService } from '../../services/discovery.js'
import type { createTelegramImportService } from '../../services/telegram-imports.js'
import type { OpenAPIHono } from '@hono/zod-openapi'
import type { AuditService } from '../../services/audit.js'
import * as schema from '../schemas.js'
import { registerCatalogRoutes } from './catalog-routes.js'
import { registerDocumentation } from './documentation.js'
import { registerJobEvents, type SubscribeToJobs } from './job-events.js'
import { createJsonRoutes } from './json-routes.js'
import { registerMediaRoutes } from './media-routes.js'
import { registerStickerRoutes } from './sticker-routes.js'
import { registerTelegramRoutes } from './telegram-routes.js'
import { registerUsageRoutes } from './usage-routes.js'
import type { OpenAIKeyService } from '../../services/openai-keys.js'
import { registerOpenAIKeyRoutes } from './openai-key-routes.js'

export type Services = {
  keys: OpenAIKeyService
  wake: () => void
  audit: AuditService
  subscribeToJobs: SubscribeToJobs
  characters: ReturnType<typeof createCharacterService>
  library: ReturnType<typeof createLibraryService>
  reviews: ReturnType<typeof createReviewService>
  jobs: ReturnType<typeof createJobService>
  analysisBatch: ReturnType<typeof createAnalysisBatchService>
  media: ReturnType<typeof createMediaService>
  search: ReturnType<typeof createSearchService>
  usage: ReturnType<typeof createUsageService>
  telegramImports?: ReturnType<typeof createTelegramImportService>
}

export function registerRoutes(app: OpenAPIHono, services: Services, preview = false) {
  registerDocumentation(app, preview)
  registerJobEvents(app, services.subscribeToJobs)
  const routes = createJsonRoutes(app)

  routes.get('/health', 'Check database readiness', schema.ok, async () => {
    await services.usage.settings()
    return { ok: true }
  })
  registerCharacterRoutes(routes, services.characters)
  registerCatalogRoutes(routes, services.library)
  registerMediaRoutes(app, services.media)
  registerTelegramRoutes(app, services.telegramImports)
  registerStickerRoutes(
    routes,
    services.library,
    services.jobs,
    services.analysisBatch,
    services.reviews,
  )
  registerUsageRoutes(routes, services.usage)
  registerOpenAIKeyRoutes(app, services.keys, services.wake)
  routes.post(
    '/search',
    'Search selected collections or compare all methods',
    schema.searchRequest,
    schema.discoverySchema,
    services.search.discover,
  )
}
