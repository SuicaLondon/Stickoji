import { canAnalyzeSticker } from '../../dashboard'
import type { Job, Sticker } from '../../types/api'
import { isPending } from './jobs'

const followDuration = 5 * 60_000

// Bound the time spent following each pending job. An old job on page load stays quiet.
// A retry or an accepted proposal can put that same job back into the queue much later.
export function pendingDeadlines(
  jobs: Job[],
  stickers: Sticker[],
  previous: Map<string, number> | undefined,
  now: number,
  retries: { jobId: string; submittedAt: number }[] = [],
) {
  const pending = new Map<string, number>()
  const eligible = new Set(stickers.filter(canAnalyzeSticker).map((sticker) => sticker.id))
  for (const job of jobs) {
    if (!isPending(job) || !eligible.has(job.sticker_id)) continue
    let started = now
    if (!previous) started = Math.min(now, Date.parse(job.created_at))
    pending.set(job.id, previous?.get(job.id) ?? started + followDuration)
  }
  // A resumed delivery can stay queued or running until the worker takes it.
  for (const { jobId, submittedAt } of retries) {
    const deadline = pending.get(jobId)
    if (deadline !== undefined) pending.set(jobId, Math.max(deadline, submittedAt + followDuration))
  }
  return pending
}
