import { useErrorMessage } from '../../hooks/app/use-error-message'
import { useI18n } from '../../hooks/app/use-i18n'
import { useRetryJob } from '../../hooks/queue/use-jobs'
import { useStickerMap } from '../../hooks/sticker/use-stickers'
import type { Job } from '../../types/api'
import { Notice } from '../ui/notice'
import { StatusMark } from '../ui/status-mark'
import { JobActions } from './job-actions'
import { JobSticker } from './job-sticker'

// A few jobs where the queue table would not fit, such as a receipt: each sticker with its state,
// its stage or error, and the retry or reconcile action the queue offers.
export function JobList({ id, jobs, label }: { id?: string; jobs: Job[]; label: string }) {
  const { messages } = useI18n()
  const errorMessage = useErrorMessage()
  const stickers = useStickerMap()
  const retry = useRetryJob()
  return (
    <div id={id} className="flex flex-col gap-2">
      {retry.isError && <Notice tone="danger">{errorMessage(retry.error)}</Notice>}
      <ul aria-label={label} className="flex flex-col divide-y divide-line">
        {jobs.map((job) => (
          <li key={job.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2">
            <JobSticker job={job} sticker={stickers.get(job.sticker_id)} />
            <span className="flex min-w-0 flex-1 flex-col">
              <StatusMark status={job.state} />
              <span className="truncate text-small text-muted" title={job.error ?? undefined}>
                {[messages.status[job.stage], job.error].filter(Boolean).join(' · ')}
              </span>
            </span>
            <JobActions job={job} sticker={stickers.get(job.sticker_id)} retry={retry} />
          </li>
        ))}
      </ul>
    </div>
  )
}
