import { useI18n } from '../../hooks/app/use-i18n'
import { routeHref } from '../../hooks/app/use-route'
import type { Collection } from '../../types/api'
import { ToggleChip } from '../ui/toggle-chip'

// Search runs over the effective members of the chosen collections.
export function ScopePicker({
  collections,
  loaded,
  selected,
  onToggle,
}: {
  collections: Collection[]
  loaded: boolean
  selected: string[]
  onToggle: (id: string) => void
}) {
  const { messages } = useI18n()
  const m = messages.search
  return (
    <fieldset className="flex flex-wrap items-center gap-1.5">
      <legend className="mb-1.5 font-display text-title">{m.collections}</legend>
      {loaded && collections.length === 0 && (
        <p className="text-small text-muted">
          {m.noCollections}{' '}
          <a className="font-bold text-cover-deep underline" href={routeHref('collections')}>
            {messages.nav.collections}
          </a>
        </p>
      )}
      {collections.map((collection) => (
        <ToggleChip
          key={collection.id}
          pressed={selected.includes(collection.id)}
          onClick={() => onToggle(collection.id)}
        >
          {collection.name}
        </ToggleChip>
      ))}
    </fieldset>
  )
}
