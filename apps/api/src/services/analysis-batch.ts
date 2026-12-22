import { analysisEstimate } from '../../../shared/analysis-cost.js'
import type { AnalysisConfirmation, AnalysisScope } from '../catalog/analysis-batch.js'
import type { createAnalysisBatchRepository } from '../repositories/analysis-batch-store.js'
import { deliverBatch, QueueUnavailable } from './hosted-analysis.js'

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
      if (deliver) {
        const unconfirmed = await deliverBatch(
          rows.map(({ jobId }) => jobId),
          deliver,
        )
        if (unconfirmed) throw new QueueUnavailable()
      }
      return { stickerIds: rows.map(({ stickerId }) => stickerId), queued: rows.length }
    },
  }
}
