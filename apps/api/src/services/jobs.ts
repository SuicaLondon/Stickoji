import { embeddingInput } from '../catalog/analysis-review.js'
import { reservation } from '../../../shared/analysis-cost.js'
import { failure, success } from '../contracts/result.js'
import { AssetUnavailable } from '../contracts/asset-storage.js'
import { operationalErrors } from '../contracts/job-errors.js'
import type { ContextRepository } from '../repositories/context-store.js'
import type { Completion, JobAction, JobFailure, JobRepository } from '../repositories/job-store.js'
import {
  analysisFrameCounts,
  analysisSchema,
  isEmbedding,
  type Measured,
  type Provider,
} from '../contracts/inference.js'
import { embeddingModel, model } from '../platform/openai/config.js'
import { analysisPrompt } from '../prompts/analysis.js'
import { analysisContext } from './context.js'
import { deliverBatch, type Deliver } from './hosted-analysis.js'
import { chargeFor } from './usage.js'
import { direct, type Dispatch } from './openai-dispatch.js'

export type AnalysisProvider = Pick<Provider, 'analyze' | 'embed'>

const budgets = {
  analysis: { model, reserved: reservation.analysis },
  embedding: { model: embeddingModel, reserved: reservation.embedding },
}

// A dispatched request that ends without a verified response may have been billed.
function classify(
  error: unknown,
  attempts: number,
  dispatched: boolean,
  answered: boolean,
): JobFailure {
  if (error instanceof Error && error.name === 'NoUsableKey')
    return { state: 'paused', error: 'No usable OpenAI key.' }
  if (error instanceof Error && error.name === 'RateLimited')
    return { state: 'failed', error: operationalErrors.rateLimit }
  let status: unknown
  if (error && typeof error === 'object' && 'statusCode' in error) status = error.statusCode
  const uncertain =
    error instanceof Error &&
    (['TimeoutError', 'AbortError', 'UncertainCharge'].includes(error.name) ||
      (typeof status === 'number' && (status >= 500 || status === 408)))
  if (dispatched && !answered && uncertain)
    return { state: 'held', error: 'Verify the provider charge before retrying.' }
  if (status === 429 && attempts < 2) return { state: 'queued', error: operationalErrors.scheduled }

  if (!dispatched && error instanceof AssetUnavailable)
    return { state: 'failed', error: operationalErrors.download }
  if (!dispatched) return { state: 'failed', error: operationalErrors.input }
  return { state: 'failed', error: operationalErrors.provider }
}

function outcomeOf(completion: Completion) {
  if (completion.kind !== 'failed') return 'success'
  if (completion.failure.state === 'held') return 'uncertain'
  return 'failed'
}

export function createJobService(
  repository: JobRepository,
  contextRepository: ContextRepository,
  provider: AnalysisProvider,
  frames: (digest: string) => Promise<Buffer[]>,
  dispatch: Dispatch = direct,
  deliver?: Deliver,
) {
  async function enqueue(stickerId: string, reanalyze?: boolean) {
    const job = await repository.enqueue(stickerId, reanalyze)
    if (!job) return failure('conflict')
    return success(job)
  }

  async function retry(jobId: string, action: JobAction) {
    const job = await repository.retry(jobId, action)
    if (!job) return failure('conflict')
    if (job.state === 'queued') await deliver?.(job)
    return success(job)
  }

  async function retryBatch(ids: string[]) {
    const selection = [...new Set(ids.map((id) => id.toLowerCase()))]
    const queued = await repository.retryBatch(selection)
    const unconfirmed = deliver ? await deliverBatch(queued, deliver) : 0
    return {
      accepted: queued.length - unconfirmed,
      unconfirmed,
      skipped: selection.length - queued.length,
    }
  }

  // Save the draft before embedding so a failed embedding retry reuses paid analysis.
  async function runNext(jobId?: string) {
    const job = await repository.claim(budgets, jobId)
    if (!job) return false

    const started = Date.now()
    let result: Measured<unknown> | undefined
    let dispatched = false
    let completion: Completion
    try {
      if (job.stage === 'analysis') {
        const images = await frames(job.digest)
        let expectedFrames: number = analysisFrameCounts.still
        if (job.moving) expectedFrames = analysisFrameCounts.animation
        if (images.length !== expectedFrames) throw new Error('Invalid frame count')
        let referenceFrames
        if (!job.hosted) referenceFrames = frames
        const { context, setId } = await analysisContext(
          contextRepository,
          job.sticker_id,
          referenceFrames,
        )
        if (!(await repository.hasActiveLease(job))) return true
        dispatched = true
        const analysis = await dispatch(job.attempt_id, () => provider.analyze(images, context))
        result = analysis

        const contextNote = analysis.setContext
        let generated
        if (setId && contextNote?.trim() && contextNote.length <= 500) {
          generated = { setId, context: contextNote.trim() }
        }
        const draft = analysisSchema.parse(analysis.value)
        if (draft.characterIds) {
          const valid = new Set(context.candidates?.map((c) => c.id))
          if (
            draft.characterIds.length !== draft.characters.length ||
            draft.characterIds.some((id) => id !== null && !valid.has(id))
          )
            throw new Error('Invalid character assignment')
        }
        if (draft.variantIds) {
          const invalid = draft.variantIds.some((variantId, i) => {
            if (!variantId) return false
            const owner = context.candidates?.find((c) => c.id === draft.characterIds?.[i])
            return !owner?.variants?.some((v) => v.id === variantId)
          })
          if (invalid || draft.variantIds.length !== draft.characters.length || !draft.characterIds)
            throw new Error('Invalid variant assignment')
        }
        if (!job.moving && draft.motion !== null) throw new Error('Unexpected motion')
        completion = {
          kind: 'analyzed',
          draft,
          model,
          promptVersion: analysisPrompt.version,
          generated,
        }
      } else {
        const input = embeddingInput(job.draft)
        if (!input) throw new Error('Analysis exceeds embedding limit')
        if (!(await repository.hasActiveLease(job))) return true
        dispatched = true
        result = await dispatch(job.attempt_id, () => provider.embed(input))
        if (!isEmbedding(result.value)) throw new Error('Invalid embedding')
        completion = { kind: 'embedded', vector: result.value, embeddingModel }
      }
    } catch (error) {
      completion = {
        kind: 'failed',
        failure: classify(error, job.attempts, dispatched, !!result),
        retryInSeconds: 2 ** job.attempts,
      }
    }

    let charge
    if (dispatched) charge = chargeFor(job.stage, outcomeOf(completion), result)
    await repository.finish(job, { started, charge, completion })
    if (completion.kind === 'failed' && completion.failure.state === 'paused') return false
    return true
  }

  return {
    enqueue,
    listJobs: repository.listJobs,
    syncJobs: repository.syncJobs,
    retry,
    retryBatch,
    runNext,
  }
}
