import { useI18n } from '../../hooks/app/use-i18n'
import type { RetryJob } from '../../hooks/queue/use-jobs'
import type { Job, Sticker } from '../../types/api'
import { formatDate, formatShortDate } from '../../utils/i18n/format'
import { StatusMark } from '../ui/status-mark'
import { JobActions } from './job-actions'
import { JobSticker } from './job-sticker'

// Phones show the stage, error and action under the state; wider screens give each a column.
export function JobRow({
  job,
  sticker,
  retry,
}: {
  job: Job
  sticker: Sticker | undefined
  retry: RetryJob
}) {
  const { messages, locale } = useI18n()
  const stage = messages.status[job.stage]
  const actions = <JobActions job={job} sticker={sticker} retry={retry} />
  return (
    <tr className="align-middle">
      <td className="px-3 py-1.5">
        <JobSticker job={job} sticker={sticker} />
      </td>
      <td
        className="px-3 py-1.5 text-data whitespace-nowrap text-muted max-md:hidden"
        title={formatDate(job.created_at, locale)}
      >
        {formatShortDate(job.created_at, locale)}
      </td>
      <td className="px-3 py-1.5">
        <StatusMark status={job.state} />
        <span className="block text-data text-muted md:hidden">
          {[stage, job.error].filter(Boolean).join(' · ')}
        </span>
        <span className="mt-1 block md:hidden">{actions}</span>
      </td>
      <td className="px-3 py-1.5 text-muted max-md:hidden">{stage}</td>
      <td className="px-3 py-1.5 text-right font-mono text-data max-md:hidden">{job.attempts}</td>
      <td className="truncate px-3 py-1.5 text-muted max-md:hidden" title={job.error ?? undefined}>
        {job.error}
      </td>
      <td className="px-3 py-1.5 text-right max-md:hidden">{actions}</td>
    </tr>
  )
}
