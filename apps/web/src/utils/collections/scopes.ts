import type { Collection, Sticker, StickerSet } from '../../types/api'

// Effective members of each collection, by collection ID, as decided by the API scope.
export type Scopes = Map<string, Set<string>>

// The library as the collection screens and the analysis counts see it: every collection, sticker
// set and sticker, with the stickers each collection effectively contains.
export type Catalog = {
  collections: Collection[]
  sets: StickerSet[]
  stickers: Sticker[]
  scopes: Scopes
}

export function inAnyCollection(stickerId: string, scopes: Scopes) {
  for (const members of scopes.values()) if (members.has(stickerId)) return true
  return false
}
