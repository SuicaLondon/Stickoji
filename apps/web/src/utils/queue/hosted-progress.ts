import { canAnalyzeSticker } from '../../dashboard'
import type { Job, Sticker } from '../../types/api'
import { isPending } from './jobs'

const followDuration = 5 * 60_000

// Bound polling by inactivity. An old queue on page load stays quiet unless work is running.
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
  const runningOnLoad =
    !previous && jobs.some((job) => job.state === 'running' && !job.redeliverable)
  let progressed = false
  for (const job of jobs) {
    if (!isPending(job)) {
      if (previous?.has(job.id)) progressed = true
      continue
    }
    // Only a queued job still needs its sticker's file.
    if (job.state === 'queued' && !eligible.has(job.sticker_id)) continue
    let started = now
    if (!previous && !runningOnLoad) started = Math.min(now, Date.parse(job.created_at))
    pending.set(job.id, previous?.get(job.id) ?? started + followDuration)
  }
  // Large batches can take longer than one window. Renew only on an observed transition.
  if (progressed) {
    for (const [id, deadline] of pending) {
      if (deadline > now) pending.set(id, now + followDuration)
    }
  }
  // A resumed delivery can stay queued or running until the worker takes it.
  for (const { jobId, submittedAt } of retries) {
    const deadline = pending.get(jobId)
    if (deadline !== undefined) pending.set(jobId, Math.max(deadline, submittedAt + followDuration))
  }
  return pending
}
