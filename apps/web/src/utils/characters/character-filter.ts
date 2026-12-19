import type { Collection } from '../../types/api'
import type { CharacterEntry } from './character-entries'

export type CharacterFilter = 'all' | 'uncollected' | 'unreferenced' | `collection:${string}`

export const collectionOnly = ({ id }: Pick<Collection, 'id'>): CharacterFilter =>
  `collection:${id}`

// Case, width and spacing never decide a match, so "ｍｏｃｈｉ " finds Mochi.
export const normalized = (text: string) =>
  text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()

function inFilter({ character }: CharacterEntry, filter: CharacterFilter) {
  if (filter === 'all') return true
  // Analysis only suggests characters that one of the sticker's collections names.
  if (filter === 'uncollected') return character.collectionIds.length === 0
  if (filter === 'unreferenced') return character.referenceStickerIds.length === 0
  return character.collectionIds.some((id) => collectionOnly({ id }) === filter)
}

// The search box looks at the name, every alias and the species.
function matchesText({ character }: CharacterEntry, query: string) {
  if (query === '') return true
  return [character.name, character.species, ...character.aliases].some((value) =>
    normalized(value).includes(query),
  )
}

export function filterCharacters(entries: CharacterEntry[], filter: CharacterFilter, text: string) {
  const query = normalized(text)
  return entries.filter((entry) => inFilter(entry, filter) && matchesText(entry, query))
}

export const countInFilter = (entries: CharacterEntry[], filter: CharacterFilter) =>
  entries.filter((entry) => inFilter(entry, filter)).length
