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

export const inAnyCollection = (stickerId: string, scopes: Scopes) =>
  [...scopes.values()].some((members) => members.has(stickerId))
