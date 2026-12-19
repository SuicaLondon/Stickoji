import { useErrorMessage } from '../../hooks/app/use-error-message'
import { useI18n } from '../../hooks/app/use-i18n'
import type { AnalysisReview } from '../../hooks/review/use-analysis-review'
import { useRetryJob } from '../../hooks/queue/use-jobs'
import type { Job, Sticker } from '../../types/api'
import { JobActions } from '../queue/job-actions'
import { Hint } from '../ui/hint'
import { Notice } from '../ui/notice'
import { RetryNotice } from '../ui/retry-notice'
import { Skeleton } from '../ui/skeleton'
import { StatusMark } from '../ui/status-mark'
import { ReviewOutcome } from './review-outcome'
import { ReviewWorkspace } from './review-workspace'

// The review sheet's content for where the sticker stands: still loading, waiting for its job,
// with a proposal or a version to correct, or following a decision already sent.
export function ReviewBody({
  review,
  sticker,
  job,
}: {
  review: AnalysisReview
  sticker: Sticker
  job: Job | undefined
}) {
  const { messages } = useI18n()
  const retry = useRetryJob()
  const errorMessage = useErrorMessage()
  const r = messages.review
  if (review.sent)
    return <ReviewOutcome sticker={sticker} sent={review.sent} reach={review.reach} />
  if (review.phase === 'failed' && review.failed) return <RetryNotice query={review.failed} />
  if (review.phase === 'loading') return <Skeleton className="h-64" />
  if (review.phase === 'unanalyzed') return <Hint>{r.unanalyzed}</Hint>
  if (review.phase === 'busy' && job)
    return (
      <Notice action={<JobActions job={job} sticker={sticker} retry={retry} />}>
        <span className="flex flex-col gap-1">
          <StatusMark status={job.state} />
          {r.busy}
          {retry.isError && errorMessage(retry.error)}
          {retry.isIdle && review.decide.isError && errorMessage(review.decide.error)}
        </span>
      </Notice>
    )
  return <ReviewWorkspace review={review} sticker={sticker} />
}
