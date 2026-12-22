import { reservation } from '../../../../shared/analysis-cost'
import { canAnalyzeSticker } from '../../dashboard'
import type { Job, Sticker } from '../../types/api'
import { isRetryable } from './jobs'

export function retrySelection(jobs: Job[], stickers: ReadonlyMap<string, Sticker>) {
  const ids: string[] = []
  let analyses = 0
  for (const job of jobs) {
    if (!isRetryable(job) || !canAnalyzeSticker(stickers.get(job.sticker_id))) continue
    ids.push(job.id)
    if (job.stage === 'analysis') analyses++
  }
  // Embedding retries reuse the saved analysis.
  const estimatedMicros = analyses * reservation.analysis + ids.length * reservation.embedding
  return { ids, analyses, estimatedMicros }
}
