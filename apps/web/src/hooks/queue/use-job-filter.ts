import { useState } from 'react'
import type { Job } from '../../types/api'
import { countJobs, type JobFilter } from '../../utils/queue/jobs'

// The queue's state filter, the jobs it shows and how many each filter would show.
export function useJobFilter(jobs: Job[]) {
  const [filter, setFilter] = useState<JobFilter>('all')
  return {
    filter,
    setFilter,
    counts: countJobs(jobs),
    shown: jobs.filter((job) => filter === 'all' || job.state === filter),
  }
}
