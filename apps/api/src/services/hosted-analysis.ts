import type { JobRepository, QueuedJob } from '../repositories/job-store.js'
import type { createJobService } from './jobs.js'

export class QueueUnavailable extends Error {}

export type Deliver = (job: QueuedJob) => Promise<void>

// The transaction has committed every job. A failed send must not strand later jobs.
const deliveryConcurrency = 4

export async function deliverBatch(queued: QueuedJob[], deliver: Deliver) {
  let unconfirmed = 0
  for (let start = 0; start < queued.length; start += deliveryConcurrency) {
    const group = queued.slice(start, start + deliveryConcurrency)
    const results = await Promise.allSettled(group.map((job) => deliver(job)))
    unconfirmed += results.filter((result) => result.status === 'rejected').length
  }
  return unconfirmed
}

export function createDelivery(
  repository: JobRepository,
  send: (jobId: string) => Promise<void>,
): Deliver {
  return async (job) => {
    try {
      await send(job.id)
    } catch {
      // The broker may have accepted the message before we lost its response.
      // Never cancel an attempt the worker has already claimed.
      await repository.markUndelivered(job)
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
