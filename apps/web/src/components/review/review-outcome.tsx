import { useErrorMessage } from '../../hooks/app/use-error-message'
import { useI18n } from '../../hooks/app/use-i18n'
import { useJobs, useRetryJob } from '../../hooks/queue/use-jobs'
import { useRefreshPublishedReach } from '../../hooks/review/use-reviews'
import type { Reach, SentDecision } from '../../hooks/review/use-analysis-review'
import type { JobState, Sticker } from '../../types/api'
import { reviewFields } from '../../utils/review/review-fields'
import { JobActions } from '../queue/job-actions'
import { Hint } from '../ui/hint'
import { Notice } from '../ui/notice'
import { RetryNotice } from '../ui/retry-notice'
import { ProgressStep, type StepState } from '../ui/progress-step'
import { StepList } from '../ui/step-list'
import { ChoiceSummary } from './choice-summary'

type EmbeddingText =
  'embeddingQueued' | 'embeddingRunning' | 'embeddingDone' | 'embeddingStopped' | 'embeddingReused'

// The embedding job publishes the decision. Until it completes, the current version stays active.
const embeddingSteps: Record<JobState, { state: StepState; text: EmbeddingText }> = {
  queued: { state: 'active', text: 'embeddingQueued' },
  running: { state: 'active', text: 'embeddingRunning' },
  completed: { state: 'done', text: 'embeddingDone' },
  failed: { state: 'attention', text: 'embeddingStopped' },
  paused: { state: 'attention', text: 'embeddingStopped' },
  held: { state: 'attention', text: 'embeddingStopped' },
  review: { state: 'waiting', text: 'embeddingQueued' },
}

// What happened to a decision: a kept version closes the review at once; a published one shows
// its embedding job and when search switches, with the queue's retry if the job stops. Whose
// search switched stays unknown until every collection's members load, and a failed lookup can
// be retried here; the step follows as soon as they load.
export function ReviewOutcome({
  sent,
  reach,
  sticker,
}: {
  sent: SentDecision
  reach: Reach
  sticker: Sticker
}) {
  const { messages, t } = useI18n()
  const errorMessage = useErrorMessage()
  const r = messages.review
  const jobs = useJobs()
  const retry = useRetryJob()
  const job = jobs.data?.find((item) => item.id === sent.jobId)
  const published = sent.decision.action !== 'keep' && (sent.reused || job?.state === 'completed')
  useRefreshPublishedReach(published)
  if (sent.decision.action === 'keep') return <Notice tone="ok">{r.keptDone}</Notice>
  let embedding = embeddingSteps[job?.state ?? 'queued']
  if (sent.reused) embedding = { state: 'done', text: 'embeddingReused' }
  const { decision } = sent
  let decided = r.decidedMerge
  if (decision.action === 'accept') decided = r.decidedAccept
  const searchNotes = {
    some: r.searchDone,
    none: r.searchNowhere,
    loading: r.searchChecking,
    failed: r.searchUnknown,
  }
  let search = r.searchWaiting
  let searchState: StepState = 'waiting'
  if (published) {
    search = t(searchNotes[reach.state], { collections: reach.names })
    searchState = 'done'
  }
  return (
    <div className="flex flex-col gap-3">
      <StepList label={r.progress}>
        <ProgressStep state="done" title={r.decided} description={decided}>
          {decision.action === 'merge' && (
            <div className="flex flex-col text-data text-muted">
              <ChoiceSummary
                taken={decision.fromCandidate}
                corrected={reviewFields.filter((field) => decision.edits?.[field] !== undefined)}
              />
            </div>
          )}
        </ProgressStep>
        <ProgressStep
          state={embedding.state}
          title={r.embedding}
          description={r[embedding.text]}
          aside={job && <JobActions job={job} sticker={sticker} retry={retry} />}
        >
          {embedding.state === 'attention' && job?.error && (
            <Hint size="data" tone="warn">
              {job.error}
            </Hint>
          )}
        </ProgressStep>
        <ProgressStep state={searchState} title={r.search} description={search} />
      </StepList>
      {reach.retry && <RetryNotice query={reach.retry}>{r.membershipFailed}</RetryNotice>}
      {retry.isError && <Notice tone="danger">{errorMessage(retry.error)}</Notice>}
    </div>
  )
}
