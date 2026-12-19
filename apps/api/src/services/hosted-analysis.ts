import type { JobRepository } from '../repositories/job-store.js'
import type { createJobService } from './jobs.js'

export class QueueUnavailable extends Error {}

export function createDelivery(repository: JobRepository, send: (jobId: string) => Promise<void>) {
  return async (jobId: string) => {
    try {
      await send(jobId)
    } catch {
      // The broker may have accepted the message before we lost its response.
      // Never cancel an attempt the worker has already claimed.
      await repository.markUndelivered(jobId)
      throw new QueueUnavailable()
    }
  }
}

export class RetryDelivery extends Error {
  constructor(readonly delaySeconds: number) {
    super('Job not ready.')
  }
}

export function createJobConsumer(
  jobs: Pick<ReturnType<typeof createJobService>, 'runNext'>,
  repository: Pick<JobRepository, 'deliveryState'>,
) {
  return async (jobId: string) => {
    // Analysis and embedding each have a separate claim and reservation. A
    // replacement stops at review until a new owner decision queues embedding.
    for (let stage = 0; stage < 2; stage++) {
      const worked = await jobs.runNext(jobId)
      const next = await repository.deliveryState(jobId)
      if (next.state === 'done') return
      if (!worked || next.state === 'running' || next.delaySeconds > 0)
        throw new RetryDelivery(Math.max(next.delaySeconds, 2))
    }
    throw new RetryDelivery(2)
  }
}
