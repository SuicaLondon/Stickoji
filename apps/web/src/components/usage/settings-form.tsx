import { useAccess } from '../../hooks/app/use-access'
import { useErrorMessage } from '../../hooks/app/use-error-message'
import { useI18n } from '../../hooks/app/use-i18n'
import { maxDollars } from '../../hooks/usage/amount'
import { useSettingsForm } from '../../hooks/usage/use-settings-form'
import type { Settings } from '../../types/api'
import { Button } from '../ui/button'
import { Field } from '../ui/field'
import { Input } from '../ui/input'
import { Panel } from '../ui/panel'

function Setting({
  label,
  hint,
  error,
  draft,
  min,
  max,
  step = 1,
}: {
  label: string
  hint: string
  error: string
  draft: { value: string; invalid: boolean; edit: (text: string) => void }
  min: number
  max: number
  step?: number
}) {
  let inputMode: 'numeric' | 'decimal' = 'numeric'
  if (step < 1) inputMode = 'decimal'
  return (
    <Field label={label} hint={hint}>
      {(describedBy) => (
        <>
          <Input
            type="number"
            inputMode={inputMode}
            min={min}
            max={max}
            step={step}
            value={draft.value}
            onChange={(event) => draft.edit(event.target.value)}
            aria-invalid={draft.invalid}
            aria-describedby={describedBy}
            className="w-full max-w-48 px-2 font-mono aria-invalid:border-danger"
          />
          {draft.invalid && (
            <span role="alert" className="text-small text-danger">
              {error}
            </span>
          )}
        </>
      )}
    </Field>
  )
}

export function SettingsForm({ current }: { current: Settings }) {
  const { canEditUsage } = useAccess()
  const { messages } = useI18n()
  const errorMessage = useErrorMessage()
  const m = messages.usage
  const form = useSettingsForm(current)
  const { save } = form
  return (
    <Panel
      as="form"
      className="flex flex-col gap-4 p-5"
      onSubmit={(event) => {
        event.preventDefault()
        if (canEditUsage) form.submit()
      }}
    >
      <h2 className="font-display text-heading">{m.settings}</h2>
      <fieldset
        disabled={!canEditUsage || save.isPending}
        className="grid min-w-0 gap-4 md:grid-cols-3"
      >
        <Setting
          label={m.budget}
          hint={m.budgetHint}
          error={m.invalidAmount}
          draft={form.budget}
          min={0}
          max={maxDollars}
          step={0.000001}
        />
        <Setting
          label={m.dailySearchLimit}
          hint={m.dailySearchHint}
          error={m.invalidDailySearchLimit}
          draft={form.dailySearchLimit}
          min={0}
          max={1000}
        />
        <Setting
          label={m.toolLimit}
          hint={m.toolLimitHint}
          error={m.invalidToolLimit}
          draft={form.toolLimit}
          min={1}
          max={50}
        />
      </fieldset>
      {canEditUsage && (
        <div className="flex items-center gap-3">
          <Button
            type="submit"
            variant="primary"
            disabled={!form.valid}
            busy={save.isPending}
            busyLabel={messages.common.saving}
          >
            {messages.common.save}
          </Button>
          {save.isSuccess && (
            <span role="status" className="text-small text-ok">
              {m.saved}
            </span>
          )}
          {save.isError && (
            <span role="alert" className="text-small text-danger">
              {errorMessage(save.error)}
            </span>
          )}
        </div>
      )}
    </Panel>
  )
}
