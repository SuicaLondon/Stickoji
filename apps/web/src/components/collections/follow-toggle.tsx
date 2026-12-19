import { Link2, Link2Off } from 'lucide-react'
import { useI18n } from '../../hooks/app/use-i18n'
import type { FollowSet } from '../../hooks/collections/use-collections'
import type { StickerSet } from '../../types/api'
import { Button } from '../ui/button'

// Following a set adds its current and future stickers; unfollowing keeps the sticker rules. Both
// states are the same button at the same width, so the rows of a page line up. The accessible
// name includes the set name, since every set row has one.
export function FollowToggle({
  set,
  followed,
  follow,
  onUnfollowed,
}: {
  set: StickerSet
  followed: boolean
  follow: FollowSet
  onUnfollowed: () => void
}) {
  const { messages } = useI18n()
  const m = messages.collections
  let Icon = Link2
  let label = m.followAction
  if (followed) {
    Icon = Link2Off
    label = m.unfollow
  }
  return (
    <Button
      size="sm"
      busy={follow.isPending && follow.variables.setId === set.id}
      className="min-w-28"
      onClick={() =>
        follow.mutate(
          { setId: set.id, follow: !followed },
          {
            onSuccess: () => {
              if (followed) onUnfollowed()
            },
          },
        )
      }
    >
      <Icon aria-hidden className="size-4" />
      {label}
      <span className="sr-only"> {set.name}</span>
    </Button>
  )
}
