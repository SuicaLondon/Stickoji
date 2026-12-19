import type { Collection, Sticker, StickerSet } from '../../types/api'
import { inAnyCollection, type Scopes } from '../collections/scopes'
import { collectionFilter, type LibraryFilter } from './sticker-filter'

// Stickers from one sticker set, or the independent stickers that belong to no set.
export type SetGroup = { key: string; set: StickerSet | undefined; stickers: Sticker[] }

// One album page: a collection's effective members, or the stickers outside every collection.
export type CollectionGroup = {
  key: string
  collection: Collection | undefined
  sets: SetGroup[]
  stickers: Sticker[]
}

type Input = {
  // The stickers that pass the library filters, in catalog order.
  stickers: Sticker[]
  collections: Collection[]
  sets: StickerSet[]
  scopes: Scopes
}

// Followed sets come first and claim their stickers, so a sticker in two sets appears once per
// page. Then the other sets in API order, then the independent stickers. Each set keeps the
// order of its own sticker list.
export function bySet(
  stickers: Sticker[],
  sets: StickerSet[],
  followed: string[] = [],
): SetGroup[] {
  const visible = new Map(stickers.map((sticker) => [sticker.id, sticker]))
  const placed = new Set<string>()
  const ordered = [
    ...sets.filter((set) => followed.includes(set.id)),
    ...sets.filter((set) => !followed.includes(set.id)),
  ]
  const groups: SetGroup[] = ordered.map((set) => ({
    key: set.id,
    set,
    stickers: set.stickers.flatMap((id) => {
      const sticker = visible.get(id)
      if (sticker === undefined || placed.has(id)) return []
      placed.add(id)
      return [sticker]
    }),
  }))
  groups.push({
    key: 'independent',
    set: undefined,
    stickers: stickers.filter((sticker) => !placed.has(sticker.id)),
  })
  return groups.filter((group) => group.stickers.length > 0)
}

// Collection, then sticker set, then sticker. A sticker appears on the page of every collection
// that contains it; stickers outside every collection share the last page.
export function libraryGroups({ stickers, collections, sets, scopes }: Input): CollectionGroup[] {
  const pages = collections.map((collection) => {
    const members = scopes.get(collection.id) ?? new Set<string>()
    const own = stickers.filter((sticker) => members.has(sticker.id))
    return {
      key: collection.id,
      collection,
      sets: bySet(own, sets, collection.sets),
      stickers: own,
    }
  })
  const loose = stickers.filter((sticker) => !inAnyCollection(sticker.id, scopes))
  const unassigned = { key: 'unassigned', collection: undefined, sets: bySet(loose, sets, []) }
  return [...pages, { ...unassigned, stickers: loose }]
}

// A collection filter shows only that page. Otherwise empty pages are dropped, except empty
// collections in the unfiltered view, which say that they are empty.
export function visibleGroups(groups: CollectionGroup[], filter: LibraryFilter, text: string) {
  const unfiltered = filter === 'all' && text.trim() === ''
  return groups.filter((group) => {
    if (filter.startsWith('collection:'))
      return group.collection !== undefined && collectionFilter(group.collection) === filter
    if (group.stickers.length > 0) return true
    return unfiltered && group.collection !== undefined
  })
}
