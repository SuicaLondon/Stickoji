import { useI18n } from '../../hooks/app/use-i18n'
import type { Collection } from '../../types/api'
import type { CharacterEntry } from '../../utils/characters/character-entries'
import {
  collectionOnly,
  countInFilter,
  type CharacterFilter,
} from '../../utils/characters/character-filter'
import { FilterChips } from '../ui/filter-chips'

// The fixed filters, then one per collection, each counting the characters it would leave. Both
// rows share one choice, as in the library.
export function DirectoryFilters({
  entries,
  collections,
  value,
  onChange,
}: {
  entries: CharacterEntry[]
  collections: Collection[]
  value: CharacterFilter
  onChange: (filter: CharacterFilter) => void
}) {
  const { messages } = useI18n()
  const m = messages.characters
  const counted = (filters: { id: CharacterFilter; label: string }[]) =>
    filters.map((filter) => ({ ...filter, count: countInFilter(entries, filter.id) }))
  const fixed = counted([
    { id: 'all', label: m.all },
    { id: 'uncollected', label: m.uncollected },
    { id: 'unreferenced', label: m.unreferenced },
  ])
  const pages = counted(
    collections.map((collection) => ({ id: collectionOnly(collection), label: collection.name })),
  )
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
      <FilterChips label={m.filters} options={fixed} value={value} onChange={onChange} />
      {pages.length > 0 && (
        <FilterChips
          label={messages.collections.title}
          options={pages}
          value={value}
          onChange={onChange}
        />
      )}
    </div>
  )
}
