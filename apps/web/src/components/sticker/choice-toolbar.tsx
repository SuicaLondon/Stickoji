import { useI18n } from '../../hooks/app/use-i18n'
import type { Collection, StickerSet } from '../../types/api'
import type { ChoiceFilter } from '../../utils/sticker/sticker-choice'
import { SearchField } from '../ui/search-field'
import { Select } from '../ui/select'

// Narrows the library by text, collection and sticker set. Each list's first option clears it.
export function ChoiceToolbar({
  filter,
  collections,
  sets,
  onChange,
}: {
  filter: ChoiceFilter
  collections: Collection[]
  sets: StickerSet[]
  onChange: (filter: ChoiceFilter) => void
}) {
  const { messages } = useI18n()
  const m = messages.characters.picker
  return (
    <div className="grid gap-2 sm:grid-cols-3">
      <SearchField
        label={messages.library.filter}
        value={filter.text}
        onValueChange={(text) => onChange({ ...filter, text })}
      />
      <Select
        label={m.collection}
        value={filter.collectionId}
        onValueChange={(collectionId) => onChange({ ...filter, collectionId })}
      >
        <option value="">{m.allCollections}</option>
        {collections.map((collection) => (
          <option key={collection.id} value={collection.id}>
            {collection.name}
          </option>
        ))}
      </Select>
      <Select
        label={m.set}
        value={filter.setId}
        onValueChange={(setId) => onChange({ ...filter, setId })}
      >
        <option value="">{m.allSets}</option>
        {sets.map((set) => (
          <option key={set.id} value={set.id}>
            {set.name}
          </option>
        ))}
      </Select>
    </div>
  )
}
