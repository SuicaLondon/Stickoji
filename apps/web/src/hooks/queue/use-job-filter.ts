import { useMemo, useState } from 'react'
import type { Job } from '../../types/api'
import { countJobs, type JobFilter } from '../../utils/queue/jobs'

// Counts cover the full history, even when the table shows a single page.
export function useJobFilter(jobs: Job[]) {
  const [filter, setFilter] = useState<JobFilter>('all')
  const counts = useMemo(() => countJobs(jobs), [jobs])
  const shown = useMemo(() => {
    if (filter === 'all') return jobs
    return jobs.filter((job) => job.state === filter)
  }, [jobs, filter])
  return { filter, setFilter, counts, shown }
}
