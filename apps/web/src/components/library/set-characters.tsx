import { useI18n } from '../../hooks/app/use-i18n'
import type { GroupCharacter } from '../../utils/library/group-characters'
import { CharacterChip } from '../characters/character-chip'

// Who shows on the stickers of a set, each with how many of them it is on. Like the facts above
// it, it follows the library filter, so it describes the tiles beneath.
export function SetCharacters({
  name,
  characters,
}: {
  name: string
  characters: GroupCharacter[]
}) {
  const { messages, t } = useI18n()
  if (characters.length === 0) return null
  return (
    <ul
      aria-label={t(messages.library.characters, { name })}
      className="flex flex-wrap gap-1.5 pt-1"
    >
      {characters.map(({ entry, count }) => (
        <li key={entry.character.id} className="flex min-w-0">
          <CharacterChip entry={entry} count={count} />
        </li>
      ))}
    </ul>
  )
}
