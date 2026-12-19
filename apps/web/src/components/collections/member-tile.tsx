import { Undo2, X, type LucideIcon } from 'lucide-react'
import { canEditCatalog } from '../../dashboard'
import { useI18n } from '../../hooks/app/use-i18n'
import { routeHref } from '../../hooks/app/use-route'
import type { SetMembership } from '../../hooks/collections/use-collections'
import {
  flippedMode,
  type MembershipMode,
  type MemberTile as Tile,
} from '../../utils/collections/collection-members'
import { cn } from '../../utils/shared/cn'
import { catalogCode } from '../../utils/sticker/catalog-code'
import { Button } from '../ui/button'
import type { Status } from '../ui/status-mark'
import { MemberSlot } from './member-slot'

// A member leaves by an exclusion or by dropping its own pick; an excluded sticker comes back.
const actions = {
  exclude: { icon: X, label: 'exclude' },
  inherit: { icon: X, label: 'remove' },
  restore: { icon: Undo2, label: 'restore' },
} as const satisfies Record<string, { icon: LucideIcon; label: string }>

function actionFor(tile: Tile, mode: MembershipMode) {
  if (tile.state === 'excluded') return actions.restore
  if (mode === 'exclude') return actions.exclude
  return actions.inherit
}

// The third level of a collection: one sticker of a set. The artwork opens the sticker in the
// library, where it can be analyzed and tagged; the corner button changes its membership here.
// A button per member would cover the artwork, so it appears on hover and focus, and stays on
// touch screens. The way back for an excluded sticker always shows.
export function MemberTile({
  tile,
  status,
  membership,
  onRemoved,
}: {
  tile: Tile
  status: Status
  membership: SetMembership
  onRemoved: () => void
}) {
  const { messages } = useI18n()
  const { sticker } = tile
  const mode = flippedMode(tile)
  const { icon: Icon, label } = actionFor(tile, mode)
  const name = messages.collections[label]
  return (
    <li className="group/tile relative flex">
      <a
        href={routeHref('library', { sticker: sticker.id })}
        className="group flex w-full rounded-control"
      >
        <MemberSlot sticker={sticker} excluded={tile.state === 'excluded'} status={status} />
      </a>
      <Button
        size="corner"
        disabled={!canEditCatalog}
        aria-label={`${name} ${catalogCode(sticker.digest)}`}
        title={name}
        busy={membership.isPending && membership.variables.stickerId === sticker.id}
        busyLabel=""
        onClick={() =>
          membership.mutate(
            { stickerId: sticker.id, mode },
            {
              onSuccess: () => {
                if (label === 'remove') onRemoved()
              },
            },
          )
        }
        className={cn(
          'absolute top-1 right-1 text-muted transition hover:text-ink',
          label !== 'restore' &&
            'opacity-0 group-focus-within/tile:opacity-100 group-hover/tile:opacity-100 aria-busy:opacity-100 pointer-coarse:opacity-100',
        )}
      >
        <Icon aria-hidden className="size-3.5" />
      </Button>
    </li>
  )
}
