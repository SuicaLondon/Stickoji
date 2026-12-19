import { useI18n } from '../../hooks/app/use-i18n'
import type { CharacterEntry } from '../../utils/characters/character-entries'
import type { AnalysisCharacter } from '../../utils/review/review-fields'

// One character as an analysis names it, with its identity and appearance: a profile and the
// variant it wears, or a subject the analysis could not identify.
export function CharacterIdentity({
  character,
  entry,
}: {
  character: AnalysisCharacter
  entry: CharacterEntry | undefined
}) {
  const { messages } = useI18n()
  const variant = entry?.character.variants?.find((item) => item.id === character.variantId)
  return (
    <span className="min-w-0 break-words">
      <span className="font-semibold">{character.name}</span>
      {variant && <span className="text-muted"> · {variant.name}</span>}
      {character.characterId === null && (
        <span className="text-faint"> · {messages.review.unidentified}</span>
      )}
    </span>
  )
}
