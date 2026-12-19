import { randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import {
  ConsumerDiscoveryError,
  InternalServerError,
  send,
  TooManyRequestsError,
} from '@vercel/queue'

export const analysisTopic = 'sticko-sticker-analysis'

function retryDelay(error: unknown) {
  if (error instanceof TooManyRequestsError) {
    const seconds = error.retryAfter ?? 1
    if (seconds <= 2) return seconds * 1000
    return
  }
  if (error instanceof InternalServerError || error instanceof ConsumerDiscoveryError) return 300
  if (error instanceof TypeError && error.cause instanceof Error) return 300
}

export async function sendAnalysis(jobId: string) {
  // A retry or an approved replacement legitimately reuses the same job ID.
  // Deduplicate transport retries of this send, not future owner decisions.
  const idempotencyKey = randomUUID()
  const publish = () => send(analysisTopic, { jobId }, { idempotencyKey })
  try {
    await publish()
  } catch (error) {
    const delay = retryDelay(error)
    if (delay === undefined) throw error
    await wait(delay)
    await publish()
  }
}
