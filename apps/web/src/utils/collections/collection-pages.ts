import type { Collection, Sticker } from '../../types/api'
import { collectionGroups, isMember, type MemberGroup } from './collection-members'
import type { Catalog } from './scopes'

// A collection as its own page shows it.
export type CollectionPage = {
  collection: Collection
  // The sticker that stands for the collection, or undefined while it is empty.
  cover: Sticker | undefined
  // Every group of the library. The page lists the ones the collection draws from.
  groups: MemberGroup[]
  sets: number
  stickers: number
}

// Every collection with its groups, its size and a cover photo. The cover is the first sticker on
// the collection's page that no earlier collection already uses, so collections that share a set
// still look different. A collection whose stickers are all taken repeats its first one.
export function collectionPages(catalog: Catalog): CollectionPage[] {
  const used = new Set<string>()
  return catalog.collections.map((collection) => {
    const groups = collectionGroups(collection, catalog)
    const listed = groups.filter((group) => group.listed)
    const members = listed.flatMap((group) =>
      group.tiles.filter(isMember).map((tile) => tile.sticker),
    )
    const cover = members.find((sticker) => !used.has(sticker.id)) ?? members.at(0)
    if (cover) used.add(cover.id)
    return {
      collection,
      cover,
      groups,
      sets: listed.filter((group) => group.set).length,
      stickers: catalog.scopes.get(collection.id)?.size ?? 0,
    }
  })
}
