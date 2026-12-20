import type { Job, JobState } from '../../types/api'

type Identity = { id: string; attempt_id?: string | null }

// Lists keep a stable order. A retried job can return to held with a new charge
// between reads, even though the job ID and state are unchanged.
export function sameIds(before: Identity[], after: Identity[]) {
  return (
    before.length === after.length &&
    before.every(
      (row, index) => row.id === after[index].id && row.attempt_id === after[index].attempt_id,
    )
  )
}

export const jobStates: JobState[] = [
  'queued',
  'running',
  'paused',
  'held',
  'failed',
  'review',
  'completed',
]
export type JobFilter = JobState | 'all'

const pendingStates = new Set<JobState>(['queued', 'running'])
const retryableStates = new Set<JobState>(['failed', 'paused'])

export const isPending = (job: Job) => pendingStates.has(job.state)
export const isRetryable = (job: Job) => retryableStates.has(job.state)
export const hasPendingJobs = (jobs: Job[] = []) => jobs.some(isPending)
// A job still needs attention until it completes: it is waiting, working, paused or failed.
export const isOpen = (job: Job | undefined): job is Job =>
  job !== undefined && job.state !== 'completed'

// How many jobs each queue filter would show.
export function countJobs(jobs: Job[]) {
  const counts: Record<JobFilter, number> = {
    all: jobs.length,
    queued: 0,
    running: 0,
    paused: 0,
    held: 0,
    review: 0,
    failed: 0,
    completed: 0,
  }
  for (const job of jobs) counts[job.state] += 1
  return counts
}

// The newest job for each sticker. The API lists jobs newest first.
export function latestJobs(jobs: Job[] = []) {
  const latest = new Map<string, Job>()
  for (const job of jobs) if (!latest.has(job.sticker_id)) latest.set(job.sticker_id, job)
  return latest
}
