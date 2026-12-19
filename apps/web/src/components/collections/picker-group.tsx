import { Plus } from 'lucide-react'
import { useId, useState } from 'react'
import { useI18n } from '../../hooks/app/use-i18n'
import type { FollowSet, SetMembership } from '../../hooks/collections/use-collections'
import type { MemberGroup } from '../../utils/collections/collection-members'
import { StickerThumb } from '../sticker/sticker-thumb'
import { Button } from '../ui/button'
import { DisclosureButton } from '../ui/disclosure-button'
import { GroupHeader } from '../ui/group-header'
import { Hint } from '../ui/hint'
import { FollowingBadge } from './following-badge'
import { PickerTile } from './picker-tile'

// One sticker set in the picker, or the independent stickers: the set's first sticker as its
// photo, how many are included, the whole set as one action and its single stickers on request.
// A followed set shows its badge where the action was, so the columns line up. Adding a set
// leaves its exclusions in place, so the group counts the stickers that stay out.
export function PickerGroup({
  group,
  follow,
  membership,
  startOpen,
}: {
  group: MemberGroup
  follow: FollowSet
  membership: SetMembership
  startOpen: boolean
}) {
  const { messages, t } = useI18n()
  const m = messages.collections
  const headingId = useId()
  const listId = useId()
  const [toggled, setToggled] = useState<boolean>()
  const open = toggled ?? startOpen
  const { set } = group
  let name = messages.library.independent
  if (set) name = set.name
  const excluded = group.tiles.filter((tile) => tile.state === 'excluded').length
  return (
    <div role="group" aria-labelledby={headingId} className="flex flex-col gap-3 py-4">
      <GroupHeader
        photo={<StickerThumb art={group.photo} size="lg" />}
        title={
          <h3 id={headingId} className="text-title break-words">
            {name}
          </h3>
        }
        facts={t(m.groupCount, { count: group.members, total: group.tiles.length })}
      >
        {group.followed && (
          <span className="flex sm:min-w-28 sm:justify-center">
            <FollowingBadge />
          </span>
        )}
        {set && !group.followed && (
          <Button
            size="sm"
            busy={follow.isPending && follow.variables.setId === set.id}
            onClick={() => follow.mutate({ setId: set.id, follow: true })}
            className="min-w-28"
          >
            <Plus aria-hidden className="size-4" />
            {m.addSet}
            <span className="sr-only"> {name}</span>
          </Button>
        )}
        <DisclosureButton
          open={open}
          controls={listId}
          label={m.chooseStickers}
          name={name}
          onToggle={() => setToggled(!open)}
          className="max-sm:ml-auto"
        />
      </GroupHeader>
      {excluded > 0 && <Hint>{t(m.keepsExcluded, { count: excluded })}</Hint>}
      {open && (
        <ul id={listId} className="grid grid-cols-results gap-x-2 gap-y-1">
          {group.tiles.map((tile) => (
            <PickerTile key={tile.sticker.id} tile={tile} membership={membership} />
          ))}
        </ul>
      )}
    </div>
  )
}
