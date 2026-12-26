import { ClipboardCheck, RotateCw } from 'lucide-react'
import { useAccess } from '../../hooks/app/use-access'
import { useI18n } from '../../hooks/app/use-i18n'
import { routeHref } from '../../hooks/app/use-route'
import type { RetryControl } from '../../hooks/queue/use-jobs'
import type { Job, Sticker } from '../../types/api'
import { jobAction } from '../../utils/queue/job-action'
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
  retry: RetryControl
}) {
  const { canEditUsage } = useAccess()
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
  const action = jobAction(job, sticker)
  const labels = {
    retry: messages.queue.retry,
    resume: messages.queue.resumeDelivery,
    check: messages.queue.checkStalled,
  }
  if (action)
    return (
      <Button
        // A refresh can change the action during a press. A new button keeps it from ending as a retry.
        key={action}
        size="sm"
        busy={retry.isPending && retry.variables?.id === job.id}
        disabled={retry.isPending}
        // The answer can put the Retry of another job, or of this one, in the same place. So the second
        // of two quick presses starts nothing.
        onClick={() => {
          if (Date.now() - retry.submittedAt >= 500) retry.mutate({ id: job.id, action })
        }}
      >
        <RotateCw aria-hidden className="size-3.5" />
        {labels[action]}
      </Button>
    )
  if (canEditUsage && job.state === 'held')
    return (
      <a href={routeHref('usage')} className="text-small font-medium text-warn underline">
        {messages.usage.reconcile}
      </a>
    )
  return null
}
