import { ClipboardCheck, RotateCw } from 'lucide-react'
import { canAnalyzeSticker, hostedDashboard } from '../../dashboard'
import { useAccess } from '../../hooks/app/use-access'
import { useI18n } from '../../hooks/app/use-i18n'
import { routeHref } from '../../hooks/app/use-route'
import type { RetryJob } from '../../hooks/queue/use-jobs'
import type { Job, Sticker } from '../../types/api'
import { isPending, isRetryable } from '../../utils/queue/jobs'
import { Button } from '../ui/button'
import { ButtonLink } from '../ui/button-link'

// Failed and paused jobs can be retried. A held job waits for its charge to be reconciled, and
// a reanalysis in review waits for the admin's decision beside its sticker.
export function JobActions({
  job,
  sticker,
  retry,
}: {
  job: Job
  sticker: Sticker | undefined
  retry: RetryJob
}) {
  const { canViewUsage } = useAccess()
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
  const stalled = hostedDashboard && job.redeliverable && isPending(job)
  let label = messages.queue.retry
  if (stalled && job.state === 'queued') label = messages.queue.resumeDelivery
  if (stalled && job.state === 'running') label = messages.queue.checkStalled
  if ((stalled || isRetryable(job)) && canAnalyzeSticker(sticker))
    return (
      <Button
        size="sm"
        busy={retry.isPending && retry.variables === job.id}
        disabled={retry.isPending}
        onClick={() => retry.mutate(job.id)}
      >
        <RotateCw aria-hidden className="size-3.5" />
        {label}
      </Button>
    )
  if (!hostedDashboard && canViewUsage && job.state === 'held')
    return (
      <a href={routeHref('usage')} className="text-small font-medium text-warn underline">
        {messages.usage.reconcile}
      </a>
    )
  return null
}
