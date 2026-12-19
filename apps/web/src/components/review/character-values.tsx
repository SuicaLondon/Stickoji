import { useI18n } from '../../hooks/app/use-i18n'
import { useCharacterCatalog } from '../../hooks/characters/use-character-catalog'
import type { AnalysisCharacter } from '../../utils/review/review-fields'
import { EmptyValue } from '../ui/empty-value'
import { CharacterIdentity } from './character-identity'

// The characters of one version, a line each, so an identification can be compared at a glance.
export function CharacterValues({ characters }: { characters: AnalysisCharacter[] }) {
  const { messages } = useI18n()
  const catalog = useCharacterCatalog()
  if (characters.length === 0) return <EmptyValue>{messages.common.none}</EmptyValue>
  return (
    <ul className="flex flex-col gap-0.5">
      {characters.map((character, index) => (
        <li key={index}>
          <CharacterIdentity character={character} entry={catalog.entryOf(character.characterId)} />
        </li>
      ))}
    </ul>
  )
}
