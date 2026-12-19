import { manualReview, reviewDecision, reviewRecord } from '../../catalog/analysis-review.js'
import type { createReviewService } from '../../services/reviews.js'
import { z } from '@hono/zod-openapi'
import {
  analysisBatchConfirm,
  analysisBatchPreview,
  analysisScope,
} from '../../catalog/analysis-batch.js'
import type { createAnalysisBatchService } from '../../services/analysis-batch.js'
import type { createJobService } from '../../services/jobs.js'
import type { createLibraryService } from '../../services/library.js'
import type { JsonRoutes } from './json-routes.js'
import * as schema from '../schemas.js'

export function registerStickerRoutes(
  routes: JsonRoutes,
  library: ReturnType<typeof createLibraryService>,
  jobs: ReturnType<typeof createJobService>,
  batch: ReturnType<typeof createAnalysisBatchService>,
  reviews: ReturnType<typeof createReviewService>,
) {
  routes.action(
    '/stickers/tags',
    'Replace manual tags',
    schema.tagsRequest,
    schema.stickerSchema,
    (input) => library.setTags(input.id, input.tags),
  )
  routes.action(
    '/stickers/analyze',
    'Start analysis or request a replacement revision',
    schema.analyzeRequest,
    schema.jobSchema,
    (input) => jobs.enqueue(input.id, input.reanalyze),
  )
  routes.post(
    '/analysis/preview',
    'Preview the eligible stickers and estimated analysis cost',
    analysisScope,
    analysisBatchPreview,
    batch.preview,
  )
  routes.post(
    '/analysis/confirm',
    'Queue the eligible stickers selected in an analysis preview',
    analysisBatchConfirm,
    z.object({ stickerIds: z.array(z.uuid()), queued: z.int().nonnegative() }),
    batch.confirm,
  )
  routes.post(
    '/stickers/history',
    'Inspect successful analysis revisions',
    schema.byId,
    z.array(schema.revisionSchema),
    (input) => library.history(input.id),
  )
  routes.post(
    '/stickers/reviews',
    'List analysis proposals and decisions for a sticker',
    schema.byId,
    z.array(reviewRecord),
    ({ id }) => reviews.list(id),
  )
  routes.action(
    '/stickers/reviews/edit',
    'Propose changes to the active revision without running inference',
    manualReview,
    schema.jobSchema,
    reviews.submit,
  )
  routes.action(
    '/stickers/reviews/decide',
    'Keep the active revision or approve a candidate or merge for embedding',
    reviewDecision,
    schema.jobSchema,
    reviews.submit,
  )
  routes.get('/jobs', 'Check queue status', z.array(schema.jobSchema), jobs.listJobs)
  routes.action(
    '/jobs/retry',
    'Retry a failed or paused job',
    schema.byId,
    schema.jobSchema,
    (input) => jobs.retry(input.id),
  )
}
