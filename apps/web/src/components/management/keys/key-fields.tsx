import { useId, useRef, useState } from 'react'
import { useI18n } from '../../../hooks/app/use-i18n'
import { Button } from '../../ui/button'
import { Field } from '../../ui/field'
import { Hint } from '../../ui/hint'
import { Input } from '../../ui/input'
import { Notice } from '../../ui/notice'
import { SheetDialog } from '../../ui/sheet-dialog'
import type { KeyActions, ManagedKey } from './use-key-actions'

function PriorityField({
  priority = 100,
  onEdit,
}: {
  priority?: number
  onEdit?: (value: number) => void
}) {
  const { messages } = useI18n()
  const m = messages.keyPanel
  return (
    <Field label={m.priority} hint={m.order}>
      {(hint) => (
        <Input
          name="priority"
          type="number"
          inputMode="numeric"
          min={0}
          max={2_147_483_647}
          required
          defaultValue={priority}
          onChange={(event) => onEdit?.(event.target.valueAsNumber)}
          aria-describedby={hint}
          className="w-40 font-mono"
        />
      )}
    </Field>
  )
}

export function PriorityEditor({ item, actions }: { item: ManagedKey; actions: KeyActions }) {
  const { messages } = useI18n()
  const [priority, setPriority] = useState(item.priority)
  const unchanged = item.priority === priority
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (!actions.pending && !unchanged) void actions.update(item, { priority })
      }}
    >
      <PriorityField priority={item.priority} onEdit={setPriority} />
      <Button type="submit" disabled={unchanged} unavailable={Boolean(actions.pending)}>
        {messages.common.save}
      </Button>
    </form>
  )
}

export function AddKeyDialog({
  first,
  add,
  onClose,
}: {
  first: boolean
  add: KeyActions['add']
  onClose: () => void
}) {
  const { messages } = useI18n()
  const m = messages.keyPanel
  const formId = useId()
  const secret = useRef<HTMLInputElement>(null)
  return (
    <SheetDialog
      title={m.add}
      width="md"
      onClose={() => {
        if (secret.current) secret.current.value = ''
        onClose()
      }}
      footer={(close) => (
        <>
          <Button onClick={close}>{messages.common.cancel}</Button>
          <Button type="submit" form={formId} variant="primary">
            {m.add}
          </Button>
        </>
      )}
    >
      {first && <Notice tone="warn">{m.first}</Notice>}
      {first && <Hint>{m.retain}</Hint>}
      <form
        id={formId}
        method="dialog"
        autoComplete="off"
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          // Native dialog submission closes the sheet. The unnamed password stays out of FormData.
          const fields = new FormData(event.currentTarget)
          const input = secret.current
          if (!input) return
          const apiKey = input.value.trim()
          input.value = ''
          void add({
            apiKey,
            priority: Number(fields.get('priority')),
            enabled: fields.has('enabled'),
          })
        }}
      >
        <Field label={m.secret} hint={m.masked}>
          {(hint) => (
            <Input
              ref={secret}
              type="password"
              autoComplete="off"
              required
              aria-describedby={hint}
            />
          )}
        </Field>
        <PriorityField />
        <label className="flex items-center gap-2 text-small">
          <input name="enabled" type="checkbox" defaultChecked className="size-4 accent-cover" />
          {m.enableNow}
        </label>
      </form>
    </SheetDialog>
  )
}
