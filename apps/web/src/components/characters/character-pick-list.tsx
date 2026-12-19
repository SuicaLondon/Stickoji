import { useState } from 'react'
import { useI18n } from '../../hooks/app/use-i18n'
import type { CharacterEntry } from '../../utils/characters/character-entries'
import { filterCharacters } from '../../utils/characters/character-filter'
import { Button } from '../ui/button'
import { Hint } from '../ui/hint'
import { SearchField } from '../ui/search-field'
import { CharacterPhoto } from './character-photo'

// Characters to pick from, each by its photo and name, with a search once the list is long.
// Picking one acts at once, so the row it was on stays busy until it is done.
export function CharacterPickList({
  id,
  entries,
  empty,
  busyId,
  labelOf,
  onPick,
}: {
  id: string
  entries: CharacterEntry[]
  empty: string
  busyId: string | undefined
  labelOf: (entry: CharacterEntry) => string
  onPick: (entry: CharacterEntry) => void
}) {
  const { messages } = useI18n()
  const [text, setText] = useState('')
  const shown = filterCharacters(entries, 'all', text)
  if (entries.length === 0) return <Hint id={id}>{empty}</Hint>
  return (
    <div id={id} className="flex flex-col gap-2">
      {entries.length > 6 && (
        <SearchField
          label={messages.inspector.findCharacter}
          value={text}
          onValueChange={setText}
        />
      )}
      {shown.length === 0 && <Hint>{messages.inspector.noCharacterMatch}</Hint>}
      <ul className="flex flex-wrap gap-1.5">
        {shown.map((entry) => (
          <li key={entry.character.id}>
            <Button
              size="sm"
              aria-label={labelOf(entry)}
              busy={busyId === entry.character.id}
              onClick={() => onPick(entry)}
              className="pl-1"
            >
              <CharacterPhoto sticker={entry.photo} size="chip" />
              {entry.character.name}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  )
}
