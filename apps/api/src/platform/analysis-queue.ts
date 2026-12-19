import { randomUUID } from 'node:crypto'
import { send } from '@vercel/queue'

export const analysisTopic = 'sticko-sticker-analysis'

export async function sendAnalysis(jobId: string) {
  // A retry or an approved replacement legitimately reuses the same job ID.
  // Deduplicate transport retries of this send, not future owner decisions.
  await send(analysisTopic, { jobId }, { idempotencyKey: randomUUID() })
}
