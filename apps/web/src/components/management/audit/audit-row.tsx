import { CircleCheck, CircleX, Clock3, ShieldBan, SkipForward } from 'lucide-react'
import { useId, useState } from 'react'
import { useI18n, type I18n } from '../../../hooks/app/use-i18n'
import type { GetResponse } from '../../../types/api'
import { formatDate, formatMicros } from '../../../utils/i18n/format'
import { Button } from '../../ui/button'
import { DisclosureButton } from '../../ui/disclosure-button'

type Entry = GetResponse<'/audit'>['items'][number]

const outcomes = {
  success: { icon: CircleCheck, tone: 'text-ok' },
  denied: { icon: ShieldBan, tone: 'text-danger' },
  failed: { icon: CircleX, tone: 'text-danger' },
  skipped: { icon: SkipForward, tone: 'text-muted' },
}

function outcomeOf(entry: Entry, { messages }: I18n) {
  const { outcome, changes, action } = entry
  if (outcome === 'success') {
    if (action === 'analysis.request' || action === 'analysis.retry' || changes.state === 'queued')
      return { icon: Clock3, tone: 'text-info', label: messages.status.queued }
    if (changes.state === 'completed')
      return { ...outcomes.success, label: messages.status.completed }
  }
  return { ...outcomes[outcome], label: messages.auditPanel.outcome[outcome] }
}

// Unknown actions and fields stay readable if the API adds a new event before the dashboard.
function labelFor(labels: Record<string, string>, key: string) {
  if (Object.hasOwn(labels, key)) return labels[key]
  return key
}

const amounts = new Set(['budget', 'previousBudget', 'cost', 'reserved'])

function changeValue(field: string, value: Entry['changes'][string], { messages, locale }: I18n) {
  if (value === null) return messages.common.none
  if (value === true) return messages.common.yes
  if (value === false) return messages.common.no
  if (Array.isArray(value)) return value.join(', ') || messages.common.none
  if (typeof value === 'number' && amounts.has(field))
    return formatMicros(value, locale, messages.common.unknown)
  if ((field === 'state' || field === 'stage') && typeof value === 'string')
    return labelFor(messages.status, value)
  return value
}

export function AuditRow({ entries, index }: { entries: Entry[]; index: number }) {
  const entry = entries[index]
  const i18n = useI18n()
  const m = i18n.messages.auditPanel
  const detailsId = useId()
  const [open, setOpen] = useState(false)
  const { actorId, displayName, targetType, targetId, occurredAt, changes } = entry
  const action = labelFor(m.actions, entry.action)
  const { icon: Icon, tone, label } = outcomeOf(entry, i18n)
  const details = Object.entries(changes)
  const nextInBatch =
    open &&
    typeof changes.batchId === 'string' &&
    entries.find((item, i) => i > index && item.changes.batchId === changes.batchId)

  return (
    <li id={`audit-${entry.id}`} tabIndex={-1} className="py-3 wrap-anywhere last:pb-0">
      <div className="flex flex-col gap-x-4 gap-y-1 md:flex-row md:items-center">
        <div className="flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2">
            <strong>{action}</strong>
            <span className={`inline-flex items-center gap-1 text-small ${tone}`}>
              <Icon aria-hidden className="size-3.5" />
              {label}
            </span>
          </div>
          <p className="text-small text-muted">
            {labelFor(m.targets, targetType)}{' '}
            {targetId && <code className="text-data select-all">{targetId}</code>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 md:w-5/12 md:justify-between">
          <div className="min-w-0 flex-1 basis-48 space-y-1 text-small text-muted md:basis-0">
            <p className="flex flex-wrap items-baseline gap-x-2">
              {actorId && displayName && <bdi className="font-bold text-ink">{displayName}</bdi>}
              {actorId && <code className="text-data select-all">{actorId}</code>}
              <span>{m.source[entry.source]}</span>
            </p>
            <time className="block" dateTime={occurredAt}>
              {formatDate(occurredAt, i18n.locale)}
            </time>
          </div>
          {details.length > 0 && (
            <DisclosureButton
              controls={detailsId}
              label={m.changes}
              name={`${action} ${entry.id}`}
              open={open}
              onToggle={() => setOpen(!open)}
            />
          )}
        </div>
      </div>
      {details.length > 0 && (
        <dl hidden={!open} id={detailsId} className="mt-3 space-y-1 text-small">
          {open &&
            details.map(([field, value]) => (
              <div key={field} className="flex flex-wrap items-baseline gap-x-3">
                <dt className="w-40 text-muted">{labelFor(m.fields, field)}</dt>
                <dd className="flex min-w-0 flex-1 basis-48 flex-wrap items-center gap-x-2">
                  <span>{changeValue(field, value, i18n)}</span>
                  {field === 'batchId' && nextInBatch && (
                    <Button
                      size="sm"
                      onClick={() => document.getElementById(`audit-${nextInBatch.id}`)?.focus()}
                    >
                      {m.nextInBatch}
                    </Button>
                  )}
                </dd>
              </div>
            ))}
        </dl>
      )}
    </li>
  )
}
