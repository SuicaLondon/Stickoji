import type { Collection, Sticker } from '../../types/api'
import {
  collectionGroups,
  indexCatalog,
  listedMembers,
  type MemberGroup,
} from './collection-members'
import type { Catalog } from './scopes'

// A collection as its own page shows it.
export type CollectionPage = {
  collection: Collection
  // The sticker that stands for the collection, or undefined while it is empty.
  cover: Sticker | undefined
  // Every group of the library. The page lists the ones the collection draws from.
  readonly groups: MemberGroup[]
  sets: number
  stickers: number
}

// Every collection with its groups, its size and a cover photo. The cover is the first sticker on
// the collection's page that no earlier collection already uses, so collections that share a set
// still look different. A collection whose stickers are all taken repeats its first one. Only an
// open collection reads its groups, so they are built on first use.
export function collectionPages(catalog: Catalog): CollectionPage[] {
  const used = new Set<string>()
  const index = indexCatalog(catalog)
  return catalog.collections.map((collection) => {
    const { members, sets } = listedMembers(collection, catalog, index)
    const cover = members.find((sticker) => !used.has(sticker.id)) ?? members.at(0)
    if (cover) used.add(cover.id)
    let groups: MemberGroup[] | undefined
    return {
      collection,
      cover,
      get groups() {
        groups ??= collectionGroups(collection, catalog, index)
        return groups
      },
      sets,
      stickers: catalog.scopes.get(collection.id)?.size ?? 0,
    }
  })
}
