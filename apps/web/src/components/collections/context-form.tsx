import { canEditCatalog } from '../../dashboard'
import { useErrorMessage } from '../../hooks/app/use-error-message'
import { useI18n } from '../../hooks/app/use-i18n'
import type { useContextForm } from '../../hooks/collections/use-context-form'
import { EditConflict } from '../characters/edit-conflict'
import { Button } from '../ui/button'
import { Field } from '../ui/field'
import { Hint } from '../ui/hint'
import { Notice } from '../ui/notice'
import { RetryNotice } from '../ui/retry-notice'

export function ContextForm({ form }: { form: ReturnType<typeof useContextForm> }) {
  const { messages } = useI18n()
  const errorMessage = useErrorMessage()
  const m = messages.context
  const { target, save } = form
  if (form.failed) return <RetryNotice query={form.failed} />
  if (form.loading) return <Hint>{messages.common.loading}</Hint>
  if (!target) return <Hint>{m.empty}</Hint>

  let hint = m.collectionHint
  if ('stickers' in target) hint = m.source[target.contextSource ?? 'pending']
  let waiting: string | undefined
  if (form.clashes.length > 0) waiting = messages.characters.conflict.waiting
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        if (canEditCatalog) form.submit()
      }}
    >
      <Field label={m.target}>
        {() => (
          <select
            className="h-10 w-full rounded-control border border-faint bg-paper px-2"
            value={target.id}
            disabled={form.dirty || save.isPending}
            onChange={(event) => form.choose(event.target.value)}
          >
            {form.targets.map((item) => (
              <option key={item.id} value={item.id}>
                {'stickers' in item && m.set}
                {'sets' in item && m.collection} · {item.name}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label={m.notes} hint={hint}>
        {(describedBy) => (
          <textarea
            aria-describedby={describedBy}
            rows={4}
            maxLength={500}
            readOnly={!canEditCatalog}
            disabled={save.isPending}
            placeholder={m.placeholder}
            value={form.text}
            onChange={(event) => form.edit(event.target.value)}
            className="w-full resize-y rounded-control border border-faint bg-paper px-3 py-2"
          />
        )}
      </Field>
      <Hint>{m.effect}</Hint>
      {save.isError && <Notice tone="danger">{errorMessage(save.error)}</Notice>}
      <EditConflict form={form} labels={{ note: m.notes }} className="flex-col items-stretch" />
      <div className="flex flex-wrap items-center justify-end gap-2">
        {save.data && (
          <span role="status" className="mr-auto text-small text-ok">
            {m.saved}
          </span>
        )}
        {form.dirty && (
          <Button variant="ghost" disabled={save.isPending} onClick={() => form.edit()}>
            {m.undo}
          </Button>
        )}
        <Button
          type="submit"
          variant="primary"
          disabled={!canEditCatalog || (!form.dirty && !save.isPending)}
          unavailable={waiting !== undefined}
          title={waiting}
          busy={save.isPending}
          busyLabel={messages.common.saving}
        >
          {messages.common.save}
        </Button>
      </div>
    </form>
  )
}
