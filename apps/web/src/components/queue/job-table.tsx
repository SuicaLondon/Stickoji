import { hostedStickerAnalysis } from '../../dashboard'
import { useI18n } from '../../hooks/app/use-i18n'
import type { RetryJob } from '../../hooks/queue/use-jobs'
import { useStickerMap } from '../../hooks/sticker/use-stickers'
import type { Job } from '../../types/api'
import { cn } from '../../utils/shared/cn'
import { Panel } from '../ui/panel'
import { TableHead, type Column } from '../ui/table-head'
import { JobRow } from './job-row'

export function JobTable({ jobs, retry }: { jobs: Job[]; retry: RetryJob }) {
  const { messages } = useI18n()
  const m = messages.queue
  const stickers = useStickerMap()
  const columns: Column[] = [
    { key: 'sticker', label: messages.common.sticker, className: 'w-40 md:w-32' },
    { key: 'created', label: messages.common.created, className: 'w-32 max-md:hidden' },
    { key: 'state', label: m.state, className: 'w-32' },
    { key: 'stage', label: m.stage, className: 'w-28 max-md:hidden' },
    { key: 'attempts', label: m.attempts, className: 'w-24 text-right max-md:hidden' },
    { key: 'message', label: m.message, className: 'max-md:hidden' },
    {
      key: 'actions',
      label: <span className="sr-only">{m.retry}</span>,
      className: cn('w-28 max-md:hidden', hostedStickerAnalysis && 'w-48'),
    },
  ]
  return (
    <Panel className="relative overflow-x-auto">
      <table className="w-full table-fixed text-left text-small md:min-w-3xl">
        <TableHead columns={columns} />
        <tbody className="divide-y divide-line">
          {jobs.map((job) => (
            <JobRow key={job.id} job={job} sticker={stickers.get(job.sticker_id)} retry={retry} />
          ))}
        </tbody>
      </table>
    </Panel>
  )
}
