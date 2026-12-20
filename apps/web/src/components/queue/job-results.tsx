import { ListChecks } from 'lucide-react'
import { useI18n } from '../../hooks/app/use-i18n'
import type { RetryJob } from '../../hooks/queue/use-jobs'
import type { Job } from '../../types/api'
import { EmptyState } from '../ui/empty-state'
import { JobTable } from './job-table'

// The filtered jobs, or why there are none: an empty queue or a filter that matches nothing.
export function JobResults({
  loaded,
  total,
  jobs,
  retry,
}: {
  loaded: boolean
  // Jobs in the queue before filtering.
  total: number
  // All jobs matching the filter, newest first.
  jobs: Job[]
  retry: RetryJob
}) {
  const { messages } = useI18n()
  const m = messages.queue
  if (jobs.length > 0) return <JobTable jobs={jobs} retry={retry} />
  if (!loaded) return null
  if (total > 0) return <EmptyState icon={ListChecks} title={m.emptyFilter} />
  return <EmptyState icon={ListChecks} title={m.empty} />
}
