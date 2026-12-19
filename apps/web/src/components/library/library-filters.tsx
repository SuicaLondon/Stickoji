import { useI18n } from '../../hooks/app/use-i18n'
import type { Collection, Sticker } from '../../types/api'
import {
  collectionFilter,
  countInFilter,
  type FilterContext,
  type LibraryFilter,
} from '../../utils/library/sticker-filter'
import { FilterChips } from '../ui/filter-chips'

// The fixed library filters, then one per collection, each with its sticker count. Both groups
// share one choice, so picking a collection replaces the fixed filter. Unidentified characters
// shows only while some sticker has a subject to resolve.
export function LibraryFilters({
  stickers,
  collections,
  context,
  value,
  onChange,
}: {
  stickers: Sticker[]
  collections: Collection[]
  context: FilterContext
  value: LibraryFilter
  onChange: (filter: LibraryFilter) => void
}) {
  const { messages } = useI18n()
  const m = messages.library
  const counted = (filters: { id: LibraryFilter; label: string }[]) =>
    filters.map((filter) => ({ ...filter, count: countInFilter(stickers, filter.id, context) }))
  const fixed = counted([
    { id: 'all', label: m.all },
    { id: 'unassigned', label: m.unassigned },
    { id: 'pending', label: m.needsAnalysis },
    { id: 'unidentified', label: m.unidentified },
  ]).filter((filter) => filter.id !== 'unidentified' || filter.count > 0 || value === filter.id)
  const pages = counted(
    collections.map((collection) => ({ id: collectionFilter(collection), label: collection.name })),
  )
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
      <FilterChips label={m.filterBy} options={fixed} value={value} onChange={onChange} />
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
