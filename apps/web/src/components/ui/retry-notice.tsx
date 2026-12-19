import type { ReactNode } from 'react'
import { useErrorMessage } from '../../hooks/app/use-error-message'
import { useI18n } from '../../hooks/app/use-i18n'
import { Button } from './button'
import { Notice } from './notice'

// A failed query, or several failed queries retried together.
type RetryQuery = { error: unknown; isFetching: boolean; refetch: () => unknown }

// The failure and a retry. Text before the error, when given, says what failed to load.
export function RetryNotice({ query, children }: { query: RetryQuery; children?: ReactNode }) {
  const { messages } = useI18n()
  const errorMessage = useErrorMessage()
  return (
    <Notice
      tone="danger"
      action={
        <Button size="sm" busy={query.isFetching} onClick={() => query.refetch()}>
          {messages.app.retry}
        </Button>
      }
    >
      {children && <>{children} </>}
      {errorMessage(query.error)}
    </Notice>
  )
}
