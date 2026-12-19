import { useI18n } from '../../hooks/app/use-i18n'
import type { SearchSession } from '../../hooks/search/use-search-session'
import { CharacterPhoto } from '../characters/character-photo'
import { Hint } from '../ui/hint'
import { ToggleChip } from '../ui/toggle-chip'
import { CharacterFieldset } from './character-fieldset'
import { CharacterLookupFailed } from './character-lookup-failed'

// Characters that every result must show, among those on stickers in the chosen collections.
// Each pill counts its stickers in the scope; choosing one never widens the scope. The hint
// belongs to the group, so it says how many stickers show every chosen character. While the
// characters load or fail to, a filter from the link waits here instead of disappearing.
export function CharacterPicker({ session }: { session: SearchSession }) {
  const { messages, t } = useI18n()
  const m = messages.search
  if (session.selected.length === 0) return null
  if (session.charactersFailed)
    return <CharacterLookupFailed session={session} failed={session.charactersFailed} />
  if (session.charactersWaiting)
    return (
      <CharacterFieldset>
        <Hint>{messages.common.loading}</Hint>
      </CharacterFieldset>
    )
  if (!session.hasCharacters) return null
  let hint = m.charactersHint
  if (session.chosen.length > 0) hint = t(m.withCharacters, { count: session.withCharacters })
  return (
    <CharacterFieldset>
      {session.characters.length === 0 && <p className="text-small text-muted">{m.noCharacters}</p>}
      {session.characters.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-1.5">
            {session.characters.map(({ entry, count }) => (
              <ToggleChip
                key={entry.character.id}
                pressed={session.chosen.includes(entry.character.id)}
                count={count}
                onClick={() => session.toggleCharacter(entry.character.id)}
              >
                <span className="-ml-2 flex">
                  <CharacterPhoto sticker={entry.photo} size="chip" />
                </span>
                {entry.character.name}
              </ToggleChip>
            ))}
          </div>
          <Hint>{hint}</Hint>
        </>
      )}
    </CharacterFieldset>
  )
}
