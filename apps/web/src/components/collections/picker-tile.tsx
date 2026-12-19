import { Check, LoaderCircle, Plus, Undo2, type LucideIcon } from 'lucide-react'
import type { SetMembership } from '../../hooks/collections/use-collections'
import {
  flippedMode,
  isMember,
  type MemberState,
  type MemberTile,
} from '../../utils/collections/collection-members'
import { cn } from '../../utils/shared/cn'
import { MemberSlot } from './member-slot'

// The corner mark says whether the sticker is in the collection, or what selecting it does. Only
// states always show, so the chosen stickers stand out: the plus waits for hover, focus or touch.
const included = { icon: Check, look: 'border-ok bg-ok text-paper' }
const marks: Record<MemberState, { icon: LucideIcon; look: string }> = {
  set: included,
  direct: included,
  excluded: { icon: Undo2, look: 'border-line-strong bg-paper text-muted' },
  out: {
    icon: Plus,
    look: 'border-line-strong bg-paper text-muted opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 group-aria-busy:opacity-100 pointer-coarse:opacity-100',
  },
}

// One sticker in the picker. The whole tile is a checkbox: checked while the sticker is in the
// collection. While its change is saved it keeps focus and ignores another press.
export function PickerTile({ tile, membership }: { tile: MemberTile; membership: SetMembership }) {
  const { sticker, state } = tile
  const busy = membership.isPending && membership.variables.stickerId === sticker.id
  let { icon: Icon } = marks[state]
  if (busy) Icon = LoaderCircle
  return (
    <li className="flex">
      <button
        type="button"
        role="checkbox"
        aria-checked={isMember(tile)}
        aria-busy={busy || undefined}
        aria-disabled={busy || undefined}
        onClick={() => {
          if (!busy) membership.mutate({ stickerId: sticker.id, mode: flippedMode(tile) })
        }}
        className="group flex w-full rounded-control text-left"
      >
        <MemberSlot
          sticker={sticker}
          excluded={state === 'excluded'}
          corner={
            <span
              className={cn(
                'flex size-6 items-center justify-center rounded-full border transition-opacity duration-150',
                marks[state].look,
              )}
            >
              <Icon
                aria-hidden
                className={cn('size-3.5', busy && 'animate-spin motion-reduce:animate-none')}
              />
            </span>
          }
        />
      </button>
    </li>
  )
}
