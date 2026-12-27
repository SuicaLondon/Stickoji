import {
  applyEdits,
  canReuseEmbeddingForKeywords,
  embeddingInput,
  mergeAnalysis,
  type ManualReview,
  type ReviewDecision,
} from '../catalog/analysis-review.js'
import { failure, success } from '../contracts/result.js'
import type { ReviewRepository } from '../repositories/review-store.js'
import type { Deliver } from './hosted-analysis.js'

export function createReviewService(repository: ReviewRepository, deliver?: Deliver) {
  async function submit(input: ManualReview | ReviewDecision) {
    const base = await repository.active(input)
    if (!base) return failure('conflict')
    if ('action' in input && input.action === 'keep') {
      const job = await repository.save(input, null)
      if (!job) return failure('conflict')
      return success(job)
    }

    let data
    if ('action' in input) {
      const candidate = await repository.candidate(input)
      if (!candidate) return failure('conflict')
      data = candidate
      if (input.action === 'merge') data = mergeAnalysis(base.data, candidate, input)
    } else {
      data = applyEdits(base.data, input.edits)
    }
    if (!base.moving && data.motion !== null) return failure('still-motion')
    if (!embeddingInput(data)) return failure('analysis-size')
    if (
      'edits' in input &&
      input.edits?.characters &&
      !(await repository.validCharacters(input.edits.characters))
    )
      return failure('invalid-identity')

    const reuseEmbedding = 'action' in input && canReuseEmbeddingForKeywords(base.data, data)
    const job = await repository.save(input, data, reuseEmbedding)
    if (!job) return failure('conflict')
    if (job.state === 'queued') await deliver?.(job)
    return success(job)
  }

  return { list: repository.list, submit }
}
