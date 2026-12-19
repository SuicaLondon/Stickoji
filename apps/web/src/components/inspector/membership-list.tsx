import { useI18n } from '../../hooks/app/use-i18n'
import { useStickerMemberships } from '../../hooks/sticker/use-sticker-memberships'
import type { Sticker } from '../../types/api'
import { Detail } from '../ui/detail'
import { CollectionMemberships } from './collection-memberships'
import { ValueList } from './value-list'

// The sets that hold the sticker and the collections that list it.
export function MembershipList({ sticker }: { sticker: Sticker }) {
  const { messages } = useI18n()
  const m = messages.inspector
  const { ownSets, rows } = useStickerMemberships(sticker)
  return (
    <div className="flex flex-col gap-3 text-small">
      <Detail label={m.sets}>
        <ValueList values={ownSets.map((set) => set.name)} empty={m.noSet} />
      </Detail>
      <Detail label={m.collections}>
        <CollectionMemberships rows={rows} />
      </Detail>
    </div>
  )
}
