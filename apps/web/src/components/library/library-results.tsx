import { useI18n } from '../../hooks/app/use-i18n'
import type { Collection } from '../../types/api'
import type { CharacterEntry } from '../../utils/characters/character-entries'
import type { CollectionPage } from '../../utils/collections/collection-pages'
import type { CollectionGroup } from '../../utils/library/library-groups'
import { EmptyState } from '../ui/empty-state'
import { EmptyLibrary } from './empty-library'
import { LibraryGroup } from './library-group'
import type { TileContext } from './sticker-grid'
import { TileSkeletons } from './tile-skeletons'

type Props = {
  status: 'pending' | 'error' | 'success'
  // Stickers in the library before filtering, and those that pass the filters.
  total: number
  visible: number
  // Undefined until every collection's membership has loaded.
  groups: CollectionGroup[] | undefined
  pageOf: (collection: Collection) => CollectionPage | undefined
  membershipFailed: boolean
  tiles: TileContext
  // Every character, so each set can show those on its stickers. None until they load.
  characters: CharacterEntry[]
}

// Loading slots, an empty library, a filter that matches nothing, or one album page per
// collection. A failed load shows only its notice, which the page renders above.
export function LibraryResults({
  status,
  total,
  visible,
  groups,
  pageOf,
  membershipFailed,
  tiles,
  characters,
}: Props) {
  const { messages } = useI18n()
  if (status === 'pending') return <TileSkeletons />
  if (total === 0) {
    if (status === 'error') return null
    return <EmptyLibrary />
  }
  if (groups === undefined) {
    if (membershipFailed) return null
    return <TileSkeletons />
  }
  if (visible === 0) return <EmptyState art="search" title={messages.library.noMatch} />
  return (
    <div className="flex flex-col gap-5">
      {groups.map((group) => (
        <LibraryGroup
          key={group.key}
          group={group}
          page={group.collection && pageOf(group.collection)}
          tiles={tiles}
          characters={characters}
        />
      ))}
    </div>
  )
}
