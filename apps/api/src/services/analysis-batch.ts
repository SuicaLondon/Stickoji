import { analysisEstimate } from '../../../shared/analysis-cost.js'
import type { AnalysisConfirmation, AnalysisScope } from '../catalog/analysis-batch.js'
import type { createAnalysisBatchRepository } from '../repositories/analysis-batch-store.js'
import { QueueUnavailable } from './hosted-analysis.js'

// The transaction has committed every job. A failed send must not strand later jobs.
const deliveryConcurrency = 4

async function deliverBatch(rows: { jobId: string }[], deliver: (jobId: string) => Promise<void>) {
  let failed = false
  for (let start = 0; start < rows.length; start += deliveryConcurrency) {
    const group = rows.slice(start, start + deliveryConcurrency)
    const results = await Promise.allSettled(group.map(({ jobId }) => deliver(jobId)))
    if (results.some((result) => result.status === 'rejected')) failed = true
  }
  if (failed) throw new QueueUnavailable()
}

export function createAnalysisBatchService(
  repository: ReturnType<typeof createAnalysisBatchRepository>,
  deliver?: (jobId: string) => Promise<void>,
) {
  return {
    async preview(scope: AnalysisScope) {
      const rows = await repository.preview(scope)
      const preview = {
        stickerIds: rows.map(({ id }) => id),
        estimatedMicros: rows.length * analysisEstimate,
      }
      if (!scope.reanalyze) return preview
      const revisionIds: Record<string, string> = {}
      for (const { id, revisionId } of rows) {
        if (revisionId) revisionIds[id] = revisionId
      }
      return { ...preview, revisionIds }
    },
    async confirm(input: AnalysisConfirmation) {
      const rows = await repository.confirm(input)
      if (deliver) await deliverBatch(rows, deliver)
      return { stickerIds: rows.map(({ stickerId }) => stickerId), queued: rows.length }
    },
  }
}
