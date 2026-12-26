import { useRef } from 'react'
import { useErrorMessage } from '../../hooks/app/use-error-message'
import { useI18n } from '../../hooks/app/use-i18n'
import { useRetryJob } from '../../hooks/queue/use-jobs'
import { formatMicros } from '../../utils/i18n/format'
import { Button } from '../ui/button'
import { Notice } from '../ui/notice'

// Reconciliation never replays a request. Only a confirmed failed job offers a retry.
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
  let message = t(m.reconciled, { cost: formatMicros(cost, locale, messages.common.unknown) })
  if (retry.isSuccess) message = m.retried
  return (
    <div className="flex flex-col gap-2">
      <Notice tone="ok">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="mr-auto">{message}</span>
          <span className="flex flex-wrap gap-1.5">
            {retryJobId && !retry.isSuccess && (
              <Button
                size="sm"
                autoFocus
                busy={retry.isPending}
                onClick={() =>
                  retry.mutate(
                    { id: retryJobId, action: 'retry' },
                    { onSuccess: () => done.current?.focus() },
                  )
                }
              >
                {m.retryJob}
              </Button>
            )}
            <Button
              ref={done}
              autoFocus={!retryJobId}
              size="sm"
              variant="ghost"
              onClick={onDismiss}
            >
              {m.done}
            </Button>
          </span>
        </div>
      </Notice>
      {retry.isError && <Notice tone="danger">{errorMessage(retry.error)}</Notice>}
    </div>
  )
}
