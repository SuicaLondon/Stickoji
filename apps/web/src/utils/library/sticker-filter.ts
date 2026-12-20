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

// Whether a sticker passes the filter. The collection a filter names is looked up once per list.
function filterTest(
  filter: LibraryFilter,
  { scopes, unidentified }: FilterContext,
): (sticker: Sticker) => boolean {
  if (filter === 'unassigned') return (sticker) => !inAnyCollection(sticker.id, scopes)
  if (filter === 'unidentified') return (sticker) => unidentified?.has(sticker.id) ?? false
  if (filter === 'pending') return (sticker) => sticker.active_revision === null
  if (filter === 'all') return () => true
  const members = [...scopes].find(([id]) => collectionFilter({ id }) === filter)?.[1]
  return (sticker) => members?.has(sticker.id) ?? false
}

// Typing filters the whole library on every keystroke, so each sticker's searchable text is
// kept until the sticker or its analysis changes.
const searchText = new WeakMap<Sticker, { analysis: Sticker['summary']; text: string }>()

// Free text matches the catalog code, lettering, description and both kinds of tags.
function matchesText(sticker: Sticker, query: string, analysis: Sticker['summary']) {
  if (query === '') return true
  let cached = searchText.get(sticker)
  if (cached === undefined || cached.analysis !== analysis) {
    const haystack = [
      catalogCode(sticker.digest),
      analysis?.text,
      analysis?.description,
      ...(analysis?.tags ?? []),
      ...sticker.manual_tags,
    ]
    cached = { analysis, text: haystack.join(' ').toLowerCase() }
    searchText.set(sticker, cached)
  }
  return cached.text.includes(query)
}

export function filterStickers(
  stickers: Sticker[],
  filter: LibraryFilter,
  text: string,
  context: FilterContext,
) {
  const query = text.trim().toLowerCase()
  const passes = filterTest(filter, context)
  return stickers.filter(
    (sticker) => passes(sticker) && matchesText(sticker, query, context.analyses.get(sticker.id)),
  )
}

export const countInFilter = (stickers: Sticker[], filter: LibraryFilter, context: FilterContext) =>
  stickers.filter(filterTest(filter, context)).length
