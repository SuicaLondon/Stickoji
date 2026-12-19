import { CircleCheck, CirclePause, TriangleAlert } from 'lucide-react'
import { useId, useState } from 'react'
import { useI18n } from '../../../hooks/app/use-i18n'
import { formatMicros, formatNumber, formatUtcDate } from '../../../utils/i18n/format'
import { Button } from '../../ui/button'
import { ConfirmDialog } from '../../ui/confirm-dialog'
import { Detail } from '../../ui/detail'
import { DisclosureButton } from '../../ui/disclosure-button'
import { PriorityEditor } from './key-fields'
import type { KeyActions, ManagedKey } from './use-key-actions'

function LifetimeUsage({ item }: { item: ManagedKey }) {
  const { locale, messages } = useI18n()
  const m = messages.usage
  const number = (n: number) => formatNumber(n, locale, messages.common.unknown)
  const money = (n: number) => formatMicros(n, locale, messages.common.unknown)
  return (
    <>
      <Detail label={m.heldKey}>
        <span className="font-mono text-data wrap-anywhere">{item.id}</span>
      </Detail>
      <h4 className="text-small font-bold">{messages.keyPanel.lifetime}</h4>
      <div className="grid grid-cols-2 gap-3 text-small tabular-nums sm:grid-cols-3 lg:grid-cols-5">
        <Detail label={m.calls}>{number(item.calls)}</Detail>
        <Detail label={m.input}>{number(item.inputTokens)}</Detail>
        <Detail label={m.output}>{number(item.outputTokens)}</Detail>
        <Detail label={m.cost}>{money(item.cost)}</Detail>
        <Detail label={m.reserved}>{money(item.reserved)}</Detail>
      </div>
    </>
  )
}

export function KeyRow({
  item,
  last,
  actions,
}: {
  item: ManagedKey
  last: boolean
  actions?: KeyActions
}) {
  const { messages, locale, t } = useI18n()
  const m = messages.keyPanel
  const detailsId = useId()
  const [expanded, setExpanded] = useState(false)
  const [confirm, setConfirm] = useState<'disable' | 'remove'>()
  const busy = actions?.pending !== undefined
  const checking = actions?.pending?.id === item.id && actions.pending.action === 'checked'
  const name = '•••• ' + item.suffix
  const removing = confirm === 'remove'
  const titles = { remove: m.confirmRemove, disable: m.confirmDisable }

  return (
    <li className="flex flex-col gap-2 py-4 last:pb-0">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex flex-1 basis-64 flex-wrap items-center gap-x-4 gap-y-1 text-small">
          <h3 className="font-mono text-body font-bold">{name}</h3>
          {item.enabled && (
            <span className="flex items-center gap-1 text-ok">
              <CircleCheck aria-hidden className="size-4" />
              {m.enabled}
            </span>
          )}
          {!item.enabled && !item.deleted && (
            <span className="flex items-center gap-1 text-muted">
              <CirclePause aria-hidden className="size-4" />
              {m.disabled}
            </span>
          )}
          <span className="text-muted tabular-nums">
            {m.priority} {item.priority}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
          {actions && (
            <>
              <Button
                size="sm"
                busy={checking}
                unavailable={busy}
                onClick={() => actions.check(item)}
              >
                {m.check}
              </Button>
              <Button
                size="sm"
                unavailable={busy}
                onClick={() => {
                  if (last) setConfirm('disable')
                  else void actions.update(item, { enabled: !item.enabled })
                }}
              >
                {item.enabled && m.disable}
                {!item.enabled && m.enable}
              </Button>
            </>
          )}
          <DisclosureButton
            open={expanded}
            controls={detailsId}
            label={m.details}
            name={name}
            onToggle={() => setExpanded(!expanded)}
            className="ml-auto"
          />
        </div>
      </div>
      {item.lastError && (
        <div className="flex items-start gap-2 text-small text-warn">
          <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          <div className="flex flex-wrap gap-x-2">
            <span>{m.errors[item.lastError]}</span>
            {item.lastErrorAt && (
              <time dateTime={item.lastErrorAt} className="text-muted">
                {formatUtcDate(item.lastErrorAt, locale)}
              </time>
            )}
          </div>
        </div>
      )}
      <div id={detailsId} hidden={!expanded} className="space-y-2 pt-2">
        <LifetimeUsage item={item} />
        {actions && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <PriorityEditor key={item.priority} item={item} actions={actions} />
            <Button variant="danger" unavailable={busy} onClick={() => setConfirm('remove')}>
              {m.remove}
            </Button>
          </div>
        )}
      </div>
      {actions && confirm && (
        <ConfirmDialog
          open
          title={t(titles[confirm], { suffix: item.suffix })}
          confirmLabel={m[confirm]}
          tone="danger"
          onClose={() => setConfirm(undefined)}
          onConfirm={() => {
            setConfirm(undefined)
            if (removing) void actions.remove(item)
            else void actions.update(item, { enabled: false })
          }}
        >
          {removing && <p>{m.erase}</p>}
          {last && <p>{m.last}</p>}
        </ConfirmDialog>
      )}
    </li>
  )
}
