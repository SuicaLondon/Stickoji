import type { Collection, Sticker } from '../../types/api'
import { inAnyCollection, type Scopes } from '../collections/scopes'
import { catalogCode } from '../sticker/catalog-code'

export type LibraryFilter =
  'all' | 'unassigned' | 'pending' | 'unidentified' | `collection:${string}`

export type FilterContext = {
  scopes: Scopes
  analyses: Map<string, NonNullable<Sticker['summary']>>
  // Stickers whose active analysis has subjects nobody has identified or reviewed yet.
  unidentified?: Set<string>
}

export const collectionFilter = (collection: Pick<Collection, 'id'>): LibraryFilter =>
  `collection:${collection.id}`

function inFilter(
  sticker: Sticker,
  filter: LibraryFilter,
  { scopes, unidentified }: FilterContext,
) {
  if (filter === 'unassigned') return !inAnyCollection(sticker.id, scopes)
  if (filter === 'unidentified') return unidentified?.has(sticker.id) ?? false
  if (filter === 'pending') return sticker.active_revision === null
  if (filter === 'all') return true
  const members = [...scopes].find(([id]) => collectionFilter({ id }) === filter)?.[1]
  return members?.has(sticker.id) ?? false
}

// Free text matches the catalog code, lettering, description and both kinds of tags.
function matchesText(sticker: Sticker, query: string, analysis: Sticker['summary']) {
  if (query === '') return true
  const haystack = [
    catalogCode(sticker.digest),
    analysis?.text,
    analysis?.description,
    ...(analysis?.tags ?? []),
    ...sticker.manual_tags,
  ]
  return haystack.join(' ').toLowerCase().includes(query)
}

export function filterStickers(
  stickers: Sticker[],
  filter: LibraryFilter,
  text: string,
  context: FilterContext,
) {
  const query = text.trim().toLowerCase()
  return stickers.filter(
    (sticker) =>
      inFilter(sticker, filter, context) &&
      matchesText(sticker, query, context.analyses.get(sticker.id)),
  )
}

export const countInFilter = (stickers: Sticker[], filter: LibraryFilter, context: FilterContext) =>
  stickers.filter((sticker) => inFilter(sticker, filter, context)).length
