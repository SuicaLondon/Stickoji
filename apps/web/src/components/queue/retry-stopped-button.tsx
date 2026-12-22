import { RotateCw } from 'lucide-react'
import { useMemo, useState } from 'react'
import { hostedStickerAnalysis } from '../../dashboard'
import { useI18n } from '../../hooks/app/use-i18n'
import { useRetryBatch } from '../../hooks/queue/use-jobs'
import { useStickerMap } from '../../hooks/sticker/use-stickers'
import type { Job } from '../../types/api'
import { formatMicros } from '../../utils/i18n/format'
import { retrySelection } from '../../utils/queue/retry-stopped'
import { Button } from '../ui/button'
import { ConfirmDialog } from '../ui/confirm-dialog'
import { Notice } from '../ui/notice'

export function RetryStoppedButton({ jobs, busy }: { jobs: Job[]; busy: boolean }) {
  const { messages, locale, t } = useI18n()
  const m = messages.queue
  const stickers = useStickerMap()
  const eligible = useMemo(() => retrySelection(jobs, stickers), [jobs, stickers])
  // Keep the confirmed list and estimate stable across live queue updates.
  const [selection, setSelection] = useState<typeof eligible>()
  const batch = useRetryBatch()
  const count = (selection ?? eligible).ids.length
  if (!count) return null
  const label = t(m.retryStopped, { count })
  let confirm: (() => void) | undefined
  if (selection && batch.isIdle) confirm = () => batch.mutate(selection.ids)
  return (
    <>
      <Button
        variant="primary"
        aria-haspopup="dialog"
        busy={batch.isPending}
        busyLabel={m.retrying}
        unavailable={busy}
        onClick={() => {
          batch.reset()
          setSelection(eligible)
        }}
      >
        <RotateCw aria-hidden className="size-4" />
        {label}
      </Button>
      <ConfirmDialog
        open={selection !== undefined}
        title={label}
        confirmLabel={m.retry}
        unavailable={busy}
        onClose={() => setSelection(undefined)}
        onConfirm={confirm}
      >
        {selection && batch.isIdle && (
          <>
            <p className="text-body text-ink">
              {t(m.retryScope, {
                cost: formatMicros(selection.estimatedMicros, locale, messages.common.unknown),
              })}
            </p>
            {hostedStickerAnalysis && selection.analyses > 0 && (
              <p>{messages.analysisBatch.batchFrames}</p>
            )}
            <p>{m.retryBackground}</p>
          </>
        )}
        {batch.isPending && <p role="status">{m.retryBackground}</p>}
        {batch.isError && <Notice tone="danger">{messages.errors.queueUnavailable}</Notice>}
        {batch.data?.accepted === count && (
          <Notice tone="ok">{t(m.retrySuccess, { count })}</Notice>
        )}
        {batch.data && batch.data.accepted < count && (
          <Notice tone="warn">{t(m.retryResult, batch.data)}</Notice>
        )}
      </ConfirmDialog>
    </>
  )
}
