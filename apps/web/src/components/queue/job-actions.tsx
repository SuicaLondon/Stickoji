import { ClipboardCheck, RotateCw } from 'lucide-react'
import { hostedDashboard } from '../../dashboard'
import { useI18n } from '../../hooks/app/use-i18n'
import { routeHref } from '../../hooks/app/use-route'
import type { RetryJob } from '../../hooks/queue/use-jobs'
import type { Job } from '../../types/api'
import { isRetryable } from '../../utils/queue/jobs'
import { Button } from '../ui/button'
import { ButtonLink } from '../ui/button-link'

// Failed and paused jobs can be retried. A held job waits for its charge to be reconciled, and
// a reanalysis in review waits for the admin's decision beside its sticker.
export function JobActions({ job, retry }: { job: Job; retry: RetryJob }) {
  const { messages } = useI18n()
  if (job.state === 'review')
    return (
      <ButtonLink
        size="sm"
        href={routeHref('library', { sticker: job.sticker_id, analysis: 'review' })}
      >
        <ClipboardCheck aria-hidden className="size-3.5" />
        {messages.review.queueAction}
      </ButtonLink>
    )
  if (hostedDashboard) return null
  if (isRetryable(job))
    return (
      <Button
        size="sm"
        busy={retry.isPending && retry.variables === job.id}
        disabled={retry.isPending}
        onClick={() => retry.mutate(job.id)}
      >
        <RotateCw aria-hidden className="size-3.5" />
        {messages.queue.retry}
      </Button>
    )
  if (job.state === 'held')
    return (
      <a href={routeHref('usage')} className="text-small font-medium text-warn underline">
        {messages.usage.reconcile}
      </a>
    )
  return null
}
