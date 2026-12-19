import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { isQueueUnavailable, post } from '../../api/client'
import { keys } from '../../api/query-keys'
import { useAction } from '../../hooks/app/use-action'
import { useErrorMessage } from '../../hooks/app/use-error-message'
import { useI18n } from '../../hooks/app/use-i18n'
import { formatMicros } from '../../utils/i18n/format'
import type { AnalysisScope } from '../../utils/queue/analysis-counts'
import { ConfirmDialog } from '../ui/confirm-dialog'
import { Notice } from '../ui/notice'
import { RetryNotice } from '../ui/retry-notice'

// Asks the API which stickers are ready and what they may cost, then queues exactly the stickers
// it counted. Mount it only while it is open, so every opening asks again.
export function AnalysisDialog({
  scope,
  name,
  onQueued,
  onClose,
}: {
  scope: AnalysisScope
  name: string
  onQueued: (count: number) => void
  onClose: () => void
}) {
  const { messages, locale, t } = useI18n()
  const errorMessage = useErrorMessage()
  const m = messages.analysisBatch
  let title = m.title
  let confirmLabel = m.confirm
  if (scope.reanalyze) {
    title = m.repeatTitle
    if (scope.type === 'sticker') title = messages.inspector.reanalyzeTitle
    confirmLabel = messages.inspector.reanalyzeConfirm
  }
  const [open, setOpen] = useState(true)
  const preview = useQuery({
    queryKey: [...keys.analysisPreview, scope],
    queryFn: () => post('/analysis/preview', scope),
    staleTime: Infinity,
    gcTime: 0,
  })
  const confirm = useAction(
    (stickerIds: string[]) =>
      post('/analysis/confirm', { ...scope, stickerIds, revisionIds: preview.data?.revisionIds }),
    [keys.jobs],
  )
  const stickerIds = preview.data?.stickerIds ?? []
  const count = stickerIds.length
  function queue() {
    confirm.mutate(stickerIds, {
      onSuccess: ({ queued }) => {
        onQueued(queued)
        setOpen(false)
      },
    })
  }
  // The button waits for the count, then leaves if there is nothing to queue.
  let onConfirm: (() => void) | undefined
  if (!isQueueUnavailable(confirm.error) && (preview.isPending || count > 0)) onConfirm = queue
  return (
    <ConfirmDialog
      open={open}
      title={t(title, { name })}
      confirmLabel={confirmLabel}
      busy={preview.isFetching || confirm.isPending}
      onConfirm={onConfirm}
      onClose={onClose}
    >
      {preview.isPending && <p role="status">{messages.common.loading}</p>}
      {preview.isError && <RetryNotice query={preview} />}
      {preview.isSuccess && count === 0 && <p>{m.nothingReady}</p>}
      {preview.isSuccess && count > 0 && (
        <p className="text-body text-ink">
          {t(m.estimate, {
            count,
            cost: formatMicros(preview.data.estimatedMicros, locale, messages.common.unknown),
          })}
        </p>
      )}
      {count > 0 && scope.type === 'set' && <p>{m.wholeSet}</p>}
      {count > 0 && scope.reanalyze && <p>{m.repeatHint}</p>}
      {count > 0 && !scope.reanalyze && scope.type !== 'sticker' && <p>{m.skipped}</p>}
      {confirm.isError && <Notice tone="danger">{errorMessage(confirm.error)}</Notice>}
    </ConfirmDialog>
  )
}
