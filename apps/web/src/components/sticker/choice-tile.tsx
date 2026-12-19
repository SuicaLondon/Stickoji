import { Check } from 'lucide-react'
import type { Sticker } from '../../types/api'
import { MemberSlot } from '../collections/member-slot'

// One sticker that can be chosen. The whole tile is the control: a radio where only one sticker
// can be chosen, a checkbox where several can. A chosen tile wears the cover ring and a check,
// and a tile that cannot be chosen for now keeps its focus and says why in its title.
export function ChoiceTile({
  sticker,
  single,
  checked,
  unavailable,
  reason,
  onToggle,
}: {
  sticker: Sticker
  single: boolean
  checked: boolean
  unavailable?: boolean
  reason?: string
  onToggle: () => void
}) {
  let role = 'checkbox'
  if (single) role = 'radio'
  return (
    <li className="flex">
      <button
        type="button"
        role={role}
        aria-checked={checked}
        aria-disabled={unavailable || undefined}
        title={reason}
        onClick={() => {
          if (!unavailable) onToggle()
        }}
        className="group flex w-full rounded-control text-left aria-checked:bg-cover-soft aria-checked:ring-2 aria-checked:ring-cover aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
      >
        <MemberSlot
          sticker={sticker}
          excluded={false}
          corner={
            checked && (
              <span className="flex size-6 items-center justify-center rounded-full bg-cover text-paper">
                <Check aria-hidden className="size-3.5" />
              </span>
            )
          }
        />
      </button>
    </li>
  )
}
