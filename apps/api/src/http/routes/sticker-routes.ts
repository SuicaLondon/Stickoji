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
import { operationalErrors } from '../../contracts/job-errors.js'
import { dashboardRole } from '../../platform/audit-actor.js'
import * as schema from '../schemas.js'

// Only owners need the billing reference and account-specific failure details.
const adminErrors = new Set(Object.values(operationalErrors))
const visibleJob = schema.jobSchema.overwrite((job) => {
  if (dashboardRole() !== 'admin') return job
  let error = null
  if (job.error && adminErrors.has(job.error)) error = job.error
  return { ...job, attempt_id: null, error }
})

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
    visibleJob,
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
    visibleJob,
    reviews.submit,
  )
  routes.action(
    '/stickers/reviews/decide',
    'Keep the active revision or approve a candidate or merge for embedding',
    reviewDecision,
    visibleJob,
    reviews.submit,
  )
  routes.get('/jobs', 'Check queue status', z.array(visibleJob), jobs.listJobs)
  routes.post(
    '/jobs/sync',
    'Read changed jobs and all retryable deliveries. Clear omitted retry flags and replace the list on reset.',
    schema.syncRequest,
    schema.syncResponse(visibleJob),
    ({ cursor }) => jobs.syncJobs(cursor),
  )
  routes.action(
    '/jobs/retry',
    'Retry a failed or paused job, resume a stalled delivery or hold a lost attempt',
    schema.retryRequest,
    visibleJob,
    (input) => jobs.retry(input.id, input.action),
  )
  routes.post(
    '/jobs/retry-batch',
    'Retry the selected jobs that are still failed or paused',
    z.object({ ids: z.array(schema.id).min(1) }).strict(),
    z.object({
      accepted: z.int().nonnegative(),
      unconfirmed: z.int().nonnegative(),
      skipped: z.int().nonnegative(),
    }),
    ({ ids }) => jobs.retryBatch(ids),
  )
}
