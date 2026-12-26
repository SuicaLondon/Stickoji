import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { hostedStickerAnalysis } from '../../dashboard'
import { useI18n } from '../../hooks/app/use-i18n'
import type { RetryJob } from '../../hooks/queue/use-jobs'
import { useStickerMap } from '../../hooks/sticker/use-stickers'
import type { Job } from '../../types/api'
import { formatNumber } from '../../utils/i18n/format'
import { cn } from '../../utils/shared/cn'
import { Button } from '../ui/button'
import { Panel } from '../ui/panel'
import { TableHead, type Column } from '../ui/table-head'
import { JobRow } from './job-row'

const pageSize = 100

export function JobTable({ jobs, retry }: { jobs: Job[]; retry: RetryJob }) {
  const { messages, locale, t } = useI18n()
  const m = messages.queue
  const stickers = useStickerMap()
  const body = useRef<HTMLTableSectionElement>(null)
  const [page, setPage] = useState(0)
  const last = Math.max(0, Math.ceil(jobs.length / pageSize) - 1)
  // Live updates can empty the last page of a filtered queue.
  if (page > last) setPage(last)
  const start = page * pageSize
  const shown = jobs.slice(start, start + pageSize)
  const { isPending, variables, submittedAt, mutate } = retry
  // Steady between retries, so rows render again only when their own job or sticker changes.
  const control = useMemo(
    () => ({ isPending, variables, submittedAt, mutate }),
    [isPending, variables, submittedAt, mutate],
  )
  // Move focus only on explicit navigation, never when a background update changes the page.
  const navigating = useRef(false)
  function goTo(next: number) {
    navigating.current = true
    setPage(next)
  }
  useLayoutEffect(() => {
    if (!navigating.current) return
    navigating.current = false
    body.current?.querySelector('a')?.focus()
  }, [page])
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
    <div className="flex flex-col gap-3">
      <Panel className="relative overflow-x-auto">
        <table className="w-full table-fixed text-left text-small md:min-w-3xl">
          <TableHead columns={columns} />
          <tbody ref={body} className="divide-y divide-line">
            {shown.map((job) => (
              <JobRow
                key={job.id}
                job={job}
                sticker={stickers.get(job.sticker_id)}
                retry={control}
              />
            ))}
          </tbody>
        </table>
      </Panel>
      {last > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button size="sm" disabled={page === 0} onClick={() => goTo(page - 1)}>
            {m.newerJobs}
          </Button>
          <p className="text-small text-muted">
            {t(m.shownJobs, {
              start: formatNumber(start + 1, locale, ''),
              end: formatNumber(start + shown.length, locale, ''),
              total: formatNumber(jobs.length, locale, ''),
            })}
          </p>
          <Button size="sm" disabled={page === last} onClick={() => goTo(page + 1)}>
            {m.olderJobs}
          </Button>
        </div>
      )}
    </div>
  )
}
