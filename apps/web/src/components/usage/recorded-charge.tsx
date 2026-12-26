import { useRef, useState } from 'react'
import { useErrorMessage } from '../../hooks/app/use-error-message'
import { useI18n } from '../../hooks/app/use-i18n'
import { useRetryJob } from '../../hooks/queue/use-jobs'
import { formatMicros } from '../../utils/i18n/format'
import { Button } from '../ui/button'
import { Notice } from '../ui/notice'

// Reconciliation never replays a request. Only a confirmed failed job offers a retry. That button
// appears late and can land where Record cost was. So Done keeps the focus and its place, and the
// second of two quick presses starts nothing.
export function RecordedCharge({
  retryJobId,
  cost,
  onDismiss,
}: {
  retryJobId?: string
  cost: number
  onDismiss: () => void
}) {
  const { messages, locale, t } = useI18n()
  const errorMessage = useErrorMessage()
  const m = messages.usage
  const retry = useRetryJob()
  const done = useRef<HTMLButtonElement>(null)
  const [recordedAt] = useState(Date.now)
  let message = t(m.reconciled, { cost: formatMicros(cost, locale, messages.common.unknown) })
  if (retry.isSuccess) message = m.retried
  return (
    <div className="flex flex-col gap-2">
      <Notice tone="ok">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="mr-auto max-sm:basis-full">{message}</span>
          <span className="ml-auto flex flex-wrap gap-1.5">
            {retryJobId && !retry.isSuccess && (
              <Button
                size="sm"
                busy={retry.isPending}
                onClick={() => {
                  if (Date.now() - recordedAt < 500) return
                  retry.mutate(
                    { id: retryJobId, action: 'retry' },
                    { onSuccess: () => done.current?.focus() },
                  )
                }}
              >
                {m.retryJob}
              </Button>
            )}
            <Button ref={done} autoFocus size="sm" variant="ghost" onClick={onDismiss}>
              {m.done}
            </Button>
          </span>
        </div>
      </Notice>
      {retry.isError && <Notice tone="danger">{errorMessage(retry.error)}</Notice>}
    </div>
  )
}
