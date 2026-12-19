import type { Sticker, StickerSet } from '../../types/api'
import { bySet, type SetGroup } from '../library/library-groups'
import { filterStickers, type FilterContext } from '../library/sticker-filter'

// The picker's search and filters. An empty ID means every collection or every set.
export type ChoiceFilter = { text: string; collectionId: string; setId: string }

export const openFilter: ChoiceFilter = { text: '', collectionId: '', setId: '' }

// The stickers that pass the picker's filters, grouped by sticker set as in the library. The
// text matches what the library filter matches; a collection keeps its effective members.
export function choiceGroups(
  stickers: Sticker[],
  sets: StickerSet[],
  filter: ChoiceFilter,
  context: FilterContext,
): SetGroup[] {
  let shown = filterStickers(stickers, 'all', filter.text, context)
  if (filter.collectionId !== '') {
    const members = context.scopes.get(filter.collectionId) ?? new Set<string>()
    shown = shown.filter((sticker) => members.has(sticker.id))
  }
  const set = sets.find((item) => item.id === filter.setId)
  if (set === undefined) return bySet(shown, sets)
  return bySet(
    shown.filter((sticker) => set.stickers.includes(sticker.id)),
    [set],
  )
}

// Selecting a chosen sticker lets it go. With room for one, a new choice replaces the old one;
// with room for more, a full selection takes no more.
export function choose(selected: string[], id: string, max: number) {
  if (selected.includes(id)) return selected.filter((value) => value !== id)
  if (max === 1) return [id]
  if (selected.length >= max) return selected
  return [...selected, id]
}
