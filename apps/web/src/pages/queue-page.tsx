import { hostedDashboard } from '../dashboard'
import { JobFilters } from '../components/queue/job-filters'
import { JobResults } from '../components/queue/job-results'
import { LiveIndicator } from '../components/queue/live-indicator'
import { QueueBanners } from '../components/queue/queue-banners'
import { RetryStoppedButton } from '../components/queue/retry-stopped-button'
import { Notice } from '../components/ui/notice'
import { PageHeader } from '../components/ui/page-header'
import { useAccess } from '../hooks/app/use-access'
import { useErrorMessage } from '../hooks/app/use-error-message'
import { useI18n } from '../hooks/app/use-i18n'
import { useJobFilter } from '../hooks/queue/use-job-filter'
import { useJobs, useRetryJob } from '../hooks/queue/use-jobs'
import type { Job } from '../types/api'
import { hasPendingJobs } from '../utils/queue/jobs'

const noJobs: Job[] = []

export function QueuePage() {
  const { owner, canEditUsage } = useAccess()
  const { messages } = useI18n()
  const errorMessage = useErrorMessage()
  const jobs = useJobs()
  const list = jobs.data ?? noJobs
  const filter = useJobFilter(list)
  const retry = useRetryJob()
  return (
    <div className="flex flex-col">
      <PageHeader title={messages.queue.title}>
        {!hostedDashboard && hasPendingJobs(list) && <LiveIndicator />}
        <RetryStoppedButton jobs={list} busy={retry.isPending || jobs.isError} />
      </PageHeader>
      <div className="flex flex-col gap-4 px-5 pb-5 lg:px-8 lg:pb-8">
        {canEditUsage && <QueueBanners jobs={list} owner={owner} />}
        {retry.isError && <Notice tone="danger">{errorMessage(retry.error)}</Notice>}
        {jobs.isError && <Notice tone="danger">{errorMessage(jobs.error)}</Notice>}
        <JobFilters counts={filter.counts} value={filter.filter} onChange={filter.setFilter} />
        <JobResults
          key={filter.filter}
          loaded={jobs.isSuccess}
          total={list.length}
          jobs={filter.shown}
          retry={retry}
        />
      </div>
    </div>
  )
}
