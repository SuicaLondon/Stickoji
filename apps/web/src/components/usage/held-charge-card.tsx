import { useCallback, useId } from 'react'
import { canAnalyzeSticker } from '../../dashboard'
import { useAccess } from '../../hooks/app/use-access'
import { useI18n } from '../../hooks/app/use-i18n'
import { routeHref } from '../../hooks/app/use-route'
import { useJobSelection } from '../../hooks/queue/use-jobs'
import { useStickerFact } from '../../hooks/sticker/use-stickers'
import type { HeldRow } from '../../hooks/usage/use-held-charges'
import type { HeldCharge, Job, Sticker } from '../../types/api'
import { formatDate, formatMicros } from '../../utils/i18n/format'
import { catalogCode } from '../../utils/sticker/catalog-code'
import { StickerThumb } from '../sticker/sticker-thumb'
import { Panel } from '../ui/panel'
import { StatusMark } from '../ui/status-mark'
import { RecordedCharge } from './recorded-charge'
import { ReconcileSteps } from './reconcile-steps'

type Props = {
  row: HeldRow
  onRecorded: (charge: HeldCharge, cost: number) => void
  onDismiss: (id: string) => void
}

// Drafts and searches have no sticker job and need no catalog lookup.
export function HeldChargeCard(props: Props) {
  if (!props.row.charge.job_id) return <ChargeCard {...props} />
  return <JobChargeCard {...props} />
}

// Reads only its own job and sticker, so analysis progress renders the card only when they change.
function JobChargeCard(props: Props) {
  const jobId = props.row.charge.job_id
  const job = useJobSelection(
    useCallback((jobs: Job[]) => jobs.find((item) => item.id === jobId), [jobId]),
  )
  const stickerId = job.data?.sticker_id
  const sticker = useStickerFact(
    useCallback(
      (stickers: Sticker[]) => stickers.find((item) => item.id === stickerId),
      [stickerId],
    ),
  )
  // A failed refresh keeps the cached job, but another attempt may have replaced it.
  if (!job.isSuccess) return <ChargeCard {...props} />
  return <ChargeCard {...props} job={job.data} sticker={sticker} />
}

function ChargeCard({
  row,
  job,
  sticker,
  onRecorded,
  onDismiss,
}: Props & { job?: Job; sticker?: Sticker }) {
  const { canEditUsage } = useAccess()
  const { messages, locale, t } = useI18n()
  const m = messages.usage
  const titleId = useId()
  const { charge } = row
  const operations: Record<string, string> = m.operations
  let operation = operations[charge.operation] ?? charge.operation
  if (!charge.job_id && charge.operation === 'analysis') operation = m.characterDraft
  let key = charge.keyId ?? messages.common.unknown
  if (charge.keyId === 'environment') key = m.environmentKey
  let status = job?.state
  if (!status && row.recorded === undefined) status = 'held'
  let retryJobId
  if (job?.state === 'failed' && job.attempt_id === charge.id && canAnalyzeSticker(sticker))
    retryJobId = job.id
  return (
    <li>
      <Panel
        as="article"
        aria-labelledby={titleId}
        className="flex flex-col gap-4 border border-warn/30 p-4 sm:p-5"
      >
        <div className="flex items-start gap-3">
          {sticker && <StickerThumb art={sticker} size="md" />}
          <div className="flex min-w-0 flex-col gap-0.5">
            <h3 id={titleId} className="flex flex-wrap items-center gap-x-2 text-title">
              {status && <StatusMark status={status} iconOnly />}
              {operation}
              {sticker && (
                <a
                  href={routeHref('library', { sticker: sticker.id })}
                  className="font-mono text-small font-normal text-muted underline hover:text-ink"
                >
                  {catalogCode(sticker.digest)}
                </a>
              )}
            </h3>
            <p className="flex flex-wrap gap-x-2 text-small text-muted">
              <span>{t(m.heldAt, { date: formatDate(charge.created_at, locale) })}</span>
              <span>
                {m.reserved}{' '}
                <span className="font-mono text-ink">
                  {formatMicros(charge.reserved, locale, messages.common.unknown)}
                </span>
              </span>
              {charge.job_id && (
                <span>
                  {m.heldJob} <span className="font-mono">{charge.job_id.slice(0, 8)}</span>
                </span>
              )}
              <span className="wrap-anywhere">
                {m.heldKey} <span className="text-ink select-all">{key}</span>
              </span>
            </p>
          </div>
        </div>
        {canEditUsage && row.recorded === undefined && (
          <ReconcileSteps charge={charge} onRecorded={(cost) => onRecorded(charge, cost)} />
        )}
        {row.recorded !== undefined && (
          <RecordedCharge
            retryJobId={retryJobId}
            cost={row.recorded}
            onDismiss={() => onDismiss(charge.id)}
          />
        )}
      </Panel>
    </li>
  )
}
