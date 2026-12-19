import { useId } from 'react'
import { useI18n } from '../../hooks/app/use-i18n'
import type { CharacterForm } from '../../hooks/characters/use-character-form'
import type { Collection } from '../../types/api'
import { ToggleChip } from '../ui/toggle-chip'

// The collections whose stickers analysis should check for this character. A character can be
// in any number of them, so each pill toggles on its own.
export function CollectionChoice({
  form,
  collections,
}: {
  form: CharacterForm
  collections: Collection[]
}) {
  const { messages } = useI18n()
  const m = messages.characters
  const labelId = useId()
  const hintId = useId()
  return (
    <div
      role="group"
      aria-labelledby={labelId}
      aria-describedby={hintId}
      className="flex flex-col gap-1.5"
    >
      <span id={labelId} className="text-label text-muted">
        {m.collections}
      </span>
      {collections.length === 0 && <p className="text-small text-muted">{m.noCollections}</p>}
      {collections.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {collections.map((collection) => (
            <ToggleChip
              key={collection.id}
              pressed={form.values.collectionIds.includes(collection.id)}
              onClick={() => form.toggleCollection(collection.id)}
            >
              {collection.name}
            </ToggleChip>
          ))}
        </div>
      )}
      <span id={hintId} className="text-data text-muted">
        {m.collectionsHint}
      </span>
    </div>
  )
}
