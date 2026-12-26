import { useI18n } from '../../hooks/app/use-i18n'
import { useStickerMemberships } from '../../hooks/sticker/use-sticker-memberships'
import type { Sticker } from '../../types/api'
import { Detail } from '../ui/detail'
import { RetryNotice } from '../ui/retry-notice'
import { Skeleton } from '../ui/skeleton'
import { CollectionMemberships } from './collection-memberships'
import { ValueList } from './value-list'

// The sets that hold the sticker and the collections that list it.
export function MembershipList({ sticker }: { sticker: Sticker }) {
  const { messages } = useI18n()
  const m = messages.inspector
  const { ownSets, setsKnown, rows, rowsKnown, failed } = useStickerMemberships(sticker)
  return (
    <div className="flex flex-col gap-3 text-small">
      {failed && <RetryNotice query={failed}>{messages.review.membershipFailed}</RetryNotice>}
      {!failed && !(setsKnown && rowsKnown) && (
        <div role="status">
          <span className="sr-only">{messages.common.loading}</span>
          <Skeleton className="h-16" />
        </div>
      )}
      {setsKnown && (
        <Detail label={m.sets}>
          <ValueList values={ownSets.map((set) => set.name)} empty={m.noSet} />
        </Detail>
      )}
      {rowsKnown && (
        <Detail label={m.collections}>
          <CollectionMemberships rows={rows} />
        </Detail>
      )}
    </div>
  )
}
