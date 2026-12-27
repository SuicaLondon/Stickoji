import { ClipboardCheck } from 'lucide-react'
import { hostedStickerAnalysis } from '../../dashboard'
import { useErrorMessage } from '../../hooks/app/use-error-message'
import { useI18n } from '../../hooks/app/use-i18n'
import { routeHref } from '../../hooks/app/use-route'
import { useAnalysisState } from '../../hooks/queue/use-analysis-state'
import { useRetryJob } from '../../hooks/queue/use-jobs'
import type { Job, Sticker } from '../../types/api'
import type { AnalysisScope } from '../../utils/queue/analysis-counts'
import { isOpen } from '../../utils/queue/jobs'
import { catalogCode } from '../../utils/sticker/catalog-code'
import { JobActions } from '../queue/job-actions'
import { StartAnalysis } from '../queue/start-analysis'
import { ButtonLink } from '../ui/button-link'
import { Hint } from '../ui/hint'
import { Notice } from '../ui/notice'
import { StatusMark } from '../ui/status-mark'

// The sticker's analysis state, its open job, and the same analysis button as its set and its
// collections have. Once the sticker is analyzed the button analyzes it again. When it cannot
// act, the row or the line beneath it says why. A proposal waiting for review takes the
// button's place until the admin decides it.
export function AnalysisActions({ sticker, job }: { sticker: Sticker; job: Job | undefined }) {
  const { messages, t } = useI18n()
  const m = messages.inspector
  const retry = useRetryJob()
  const errorMessage = useErrorMessage()
  const { countsOf, statusOf } = useAnalysisState()
  const scope: AnalysisScope = { type: 'sticker', id: sticker.id }
  const counts = countsOf(scope)
  const reviewing = job?.state === 'review'
  const open = isOpen(job) && !reviewing
  return (
    <div className="flex flex-col gap-3 px-5 py-3">
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-3">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 text-small text-muted">
          <StatusMark status={statusOf(sticker)} />
          {open && <span>{t(m.openJob, { stage: messages.status[job.stage] })}</span>}
        </span>
        {hostedStickerAnalysis && open && <JobActions job={job} sticker={sticker} retry={retry} />}
        {!reviewing && (
          <StartAnalysis
            scope={scope}
            sticker={sticker}
            name={catalogCode(sticker.digest)}
            counts={counts}
          />
        )}
        {reviewing && (
          <ButtonLink
            size="sm"
            variant="primary"
            href={routeHref('library', { sticker: sticker.id, analysis: 'review' })}
          >
            <ClipboardCheck aria-hidden className="size-3.5" />
            {messages.review.open}
          </ButtonLink>
        )}
      </div>
      {reviewing && <Hint>{messages.review.waiting}</Hint>}
      {job?.state === 'failed' && job.error && <Notice tone="danger">{job.error}</Notice>}
      {hostedStickerAnalysis && job?.state === 'paused' && job.error && (
        <Notice tone="warn">{job.error}</Notice>
      )}
      {retry.isError && retry.variables.id === job?.id && (
        <Notice tone="danger">{errorMessage(retry.error)}</Notice>
      )}
    </div>
  )
}
