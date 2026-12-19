import { useErrorMessage } from '../../hooks/app/use-error-message'
import { useI18n } from '../../hooks/app/use-i18n'
import { maxDollars } from '../../hooks/usage/amount'
import { useReconcileForm } from '../../hooks/usage/use-reconcile-form'
import type { HeldCharge } from '../../types/api'
import { formatUtcDate } from '../../utils/i18n/format'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { Notice } from '../ui/notice'

// The list already numbers the steps for assistive technology, so the drawn numbers are hidden.
const marker =
  'flex size-6 shrink-0 items-center justify-center rounded-full bg-warn-soft font-display text-small font-semibold text-warn'

// Check billing first, then record the amount it shows. Nothing is sent until the admin confirms.
export function ReconcileSteps({
  charge,
  onRecorded,
}: {
  charge: HeldCharge
  onRecorded: (cost: number) => void
}) {
  const { messages, locale, t } = useI18n()
  const errorMessage = useErrorMessage()
  const m = messages.usage
  const form = useReconcileForm(charge.id, onRecorded)
  return (
    <ol className="flex flex-col gap-3 text-small">
      <li className="flex gap-3">
        <span aria-hidden className={marker}>
          1
        </span>
        <p className="pt-0.5">
          {t(m.stepBilling, { time: formatUtcDate(charge.created_at, locale) })}
        </p>
      </li>
      <li className="flex gap-3">
        <span aria-hidden className={marker}>
          2
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-2.5 pt-0.5">
          <p>{m.stepCost}</p>
          <form
            className="flex flex-wrap items-end gap-x-4 gap-y-3"
            onSubmit={(event) => {
              event.preventDefault()
              form.submit()
            }}
          >
            <label className="flex flex-col gap-1 text-label text-muted">
              {m.reconcileCost}
              <Input
                type="number"
                inputMode="decimal"
                min={0}
                max={maxDollars}
                step="0.000001"
                aria-invalid={form.invalid}
                disabled={form.reconcile.isPending}
                value={form.cost}
                onChange={(event) => form.setCost(event.target.value)}
                className="w-40 px-2 font-mono aria-invalid:border-danger"
              />
            </label>
            <label className="flex min-h-10 items-center gap-2">
              <input
                type="checkbox"
                checked={form.verified}
                disabled={form.reconcile.isPending}
                onChange={(event) => form.setVerified(event.target.checked)}
                className="size-4 shrink-0"
              />
              {m.reconcileConfirm}
            </label>
            <Button type="submit" disabled={!form.ready} busy={form.reconcile.isPending}>
              {m.reconcile}
            </Button>
          </form>
          {form.invalid && (
            <p role="alert" className="text-danger">
              {m.invalidAmount}
            </p>
          )}
          {form.reconcile.isError && (
            <Notice tone="danger">{errorMessage(form.reconcile.error)}</Notice>
          )}
        </div>
      </li>
    </ol>
  )
}
