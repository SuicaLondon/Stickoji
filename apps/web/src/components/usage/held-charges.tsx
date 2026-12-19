import { CircleCheck } from 'lucide-react'
import { useId } from 'react'
import { useI18n } from '../../hooks/app/use-i18n'
import { useHeldCharges } from '../../hooks/usage/use-held-charges'
import type { HeldCharge } from '../../types/api'
import { Hint } from '../ui/hint'
import { HeldChargeCard } from './held-charge-card'

// Charges whose outcome the provider never confirmed stay here until billing is checked.
export function HeldCharges({ charges }: { charges: HeldCharge[] | undefined }) {
  const { messages } = useI18n()
  const m = messages.usage
  const id = useId()
  const { rows, loaded, heading, record, dismiss } = useHeldCharges(charges)
  if (!loaded) return null
  const any = rows.length > 0
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 id={id} ref={heading} tabIndex={-1} className="font-display text-heading">
          {m.held}
        </h2>
        {!any && (
          <span className="inline-flex items-center gap-1 text-small text-ok">
            <CircleCheck aria-hidden className="size-4 self-center" />
            {m.heldEmpty}
          </span>
        )}
      </div>
      {any && <Hint className="max-w-3xl">{m.heldHint}</Hint>}
      {any && (
        <ul className="flex flex-col gap-3">
          {rows.map((row) => (
            <HeldChargeCard key={row.charge.id} row={row} onRecorded={record} onDismiss={dismiss} />
          ))}
        </ul>
      )}
    </section>
  )
}
