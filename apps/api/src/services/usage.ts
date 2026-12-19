import { failure, success } from '../contracts/result.js'
import { reservation } from '../../../shared/analysis-cost.js'
import { direct, type Dispatch } from './openai-dispatch.js'
import type { Measured } from '../contracts/inference.js'
import { embeddingModel, model } from '../platform/openai/config.js'
import type { UsageCharge, UsageRepository } from '../repositories/usage-store.js'

export type Stage = 'analysis' | 'embedding'
type Operation = Stage | 'query' | 'agent'

export { analysisEstimate } from '../../../shared/analysis-cost.js'

function usesEmbeddings(operation: Operation) {
  return operation === 'embedding' || operation === 'query'
}

export function estimate(operation: Operation, inputTokens: number, outputTokens: number) {
  if (usesEmbeddings(operation)) return Math.ceil(inputTokens / 50)
  return Math.ceil((inputTokens + 5 * outputTokens) / 10)
}

export function chargeFor(
  operation: Operation,
  outcome: UsageCharge['outcome'],
  result?: Measured<unknown>,
): UsageCharge {
  const input = result?.inputTokens
  let output = result?.outputTokens ?? undefined
  if (output === undefined && result && usesEmbeddings(operation)) output = 0

  let cost = null
  if (input !== undefined && output !== undefined) {
    cost = estimate(operation, input, output)
  } else if (outcome === 'failed' && !result) {
    cost = 0
  }

  return { outcome, input_tokens: input ?? null, output_tokens: output ?? null, cost }
}

export class BudgetExhausted extends Error {}

function rejectedBeforeBilling(error: unknown) {
  if (!(error instanceof Error)) return false
  if ('statusCode' in error && (error.statusCode === 401 || error.statusCode === 429)) return true
  return ['NoUsableKey', 'RateLimited', 'RejectedRequest'].includes(error.name)
}

export function failedCharge(operation: Operation, error: unknown, response?: Measured<unknown>) {
  if (rejectedBeforeBilling(error)) return chargeFor(operation, 'failed')
  return chargeFor(operation, 'uncertain', response)
}

export function createUsageService(repository: UsageRepository, dispatch: Dispatch = direct) {
  async function reconcile(id: string, cost: number) {
    if (!Number.isSafeInteger(cost) || cost < 0) return failure('conflict')
    if (!(await repository.reconcileHeldCharge(id, cost))) return failure('conflict')
    return success({ ok: true })
  }

  async function metered<T>(operation: 'query' | 'agent', call: () => Promise<Measured<T>>) {
    const requests = {
      query: { model: embeddingModel, reserved: reservation.embedding },
      agent: { model, reserved: reservation.analysis },
    }
    const request = requests[operation]
    const id = await repository.reserveSearch(operation, request.model, request.reserved)
    if (!id) throw new BudgetExhausted('Monthly AI budget exhausted.')
    const started = Date.now()
    let result: Measured<T>
    try {
      result = await dispatch(id, call)
    } catch (error) {
      await repository.settle(id, started, failedCharge(operation, error))
      throw error
    }
    await repository.settle(id, started, chargeFor(operation, 'success', result))
    return result.value
  }

  return {
    settings: repository.settings,
    configure: repository.configure,
    usage: repository.usage,
    reconcile,
    metered,
  }
}
