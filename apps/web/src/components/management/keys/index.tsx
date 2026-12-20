import { useQuery } from '@tanstack/react-query'
import { KeyRound, Plus, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { get } from '../../../api/client'
import { keys } from '../../../api/query-keys'
import { hostedDashboard } from '../../../dashboard'
import { useAccess } from '../../../hooks/app/use-access'
import { useI18n } from '../../../hooks/app/use-i18n'
import { Button } from '../../ui/button'
import { Hint } from '../../ui/hint'
import { Notice } from '../../ui/notice'
import { Panel } from '../../ui/panel'
import { RetryNotice } from '../../ui/retry-notice'
import { Skeleton } from '../../ui/skeleton'
import { AddKeyDialog } from './key-fields'
import { KeyRow } from './key-row'
import { useKeyActions } from './use-key-actions'

export function KeyPanel() {
  const { owner, canEditUsage } = useAccess()
  const { messages, t } = useI18n()
  const m = messages.keyPanel
  const query = useQuery({
    queryKey: keys.openAIKeys,
    queryFn: () => get('/openai-keys'),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
  const actions = useKeyActions()
  const { feedback, pending } = actions
  const [adding, setAdding] = useState(false)
  if (query.isError) return <RetryNotice query={query} />
  if (!query.data)
    return (
      <div role="status">
        <span className="sr-only">{messages.common.loading}</span>
        <Skeleton className="h-48" />
      </div>
    )

  const { items, environmentActive, encryptionReady } = query.data
  const current = items.filter((item) => !item.deleted).sort((a, b) => a.priority - b.priority)
  const removed = items.filter((item) => item.deleted)
  const enabled = current.filter((item) => item.enabled).length
  const editable = owner && canEditUsage && encryptionReady && feedback?.message !== 'setup'
  let controls: typeof actions | undefined
  if (editable) controls = actions

  return (
    <div className="flex flex-col gap-5">
      <Panel as="section" className="flex flex-col gap-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-heading">{m.title}</h2>
          <div className="ml-auto flex items-center gap-2">
            <Button
              aria-label={messages.management.refresh}
              title={messages.management.refresh}
              className="max-sm:size-10 max-sm:px-0"
              busy={pending?.action === 'refresh'}
              unavailable={Boolean(pending)}
              onClick={actions.refresh}
            >
              {pending?.action !== 'refresh' && <RefreshCw aria-hidden className="size-4" />}
              <span className="max-sm:hidden">{messages.management.refresh}</span>
            </Button>
            {editable && (
              <Button
                variant="primary"
                busy={pending?.action === 'added'}
                unavailable={Boolean(pending)}
                onClick={() => setAdding(true)}
              >
                {pending?.action !== 'added' && <Plus aria-hidden className="size-4" />}
                {m.add}
              </Button>
            )}
          </div>
        </div>
        <div className="space-y-1 wrap-anywhere">
          <Hint>
            {environmentActive && m.environment}
            {!environmentActive && m.managed}
          </Hint>
          {editable && current.length > 0 && <Hint>{m.scope}</Hint>}
        </div>
        {owner && canEditUsage && !editable && (
          <Notice tone="warn" className="wrap-anywhere">
            {hostedDashboard && m.hostedSetup}
            {!hostedDashboard && m.setup}
          </Notice>
        )}
        {editable && !environmentActive && enabled === 0 && (
          <Notice tone="warn">
            {hostedDashboard && m.hostedPaused}
            {!hostedDashboard && m.paused}
          </Notice>
        )}
        {feedback && feedback.message !== 'setup' && (
          <Notice tone={feedback.tone}>
            {t(m[feedback.message], {
              suffix: feedback.suffix ?? '',
              reason: m.errors[feedback.reason ?? 'uncertain'],
            })}
          </Notice>
        )}
        {current.length === 0 && (
          <div className="flex flex-col items-center gap-1 border-t border-line py-6 text-center">
            <span className="mb-2 flex size-14 -rotate-3 items-center justify-center rounded-slot border-2 border-dashed border-line-strong slot">
              <KeyRound aria-hidden className="size-6 text-faint" />
            </span>
            <p className="font-display text-title">{m.empty}</p>
            {editable && <Hint>{m.start}</Hint>}
          </div>
        )}
        {current.length > 0 && (
          <ul className="divide-y divide-line border-t border-line">
            {current.map((item) => (
              <KeyRow
                key={item.id}
                item={item}
                last={item.enabled && enabled === 1}
                actions={controls}
              />
            ))}
          </ul>
        )}
        {adding && editable && (
          <AddKeyDialog
            first={items.length === 0}
            add={actions.add}
            onClose={() => setAdding(false)}
          />
        )}
      </Panel>
      {removed.length > 0 && (
        <Panel as="section" className="p-5">
          <h2 className="font-display text-heading">{m.removed}</h2>
          <ul className="mt-4 divide-y divide-line border-t border-line">
            {removed.map((item) => (
              <KeyRow key={item.id} item={item} last={false} />
            ))}
          </ul>
        </Panel>
      )}
    </div>
  )
}
