import { Plus, X } from 'lucide-react'
import { useI18n } from '../../hooks/app/use-i18n'
import { useCharacterCatalog } from '../../hooks/characters/use-character-catalog'
import type { AnalysisCharacter } from '../../utils/review/review-fields'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { CharacterIdentity } from './character-identity'

// Subjects are numbered among themselves, in list order, so each input has its own name.
const subjectNumber = (value: AnalysisCharacter[], index: number) =>
  value.slice(0, index + 1).filter((character) => character.characterId === null).length

// Corrected characters. A profile keeps its identity and appearance and can only be removed;
// the subjects the analysis could not identify can be renamed, removed or added. Linking a
// profile stays with the inspector's linked characters.
export function CharacterCorrection({
  value,
  onChange,
  subject,
  onSubject,
  label,
  hintId,
}: {
  value: AnalysisCharacter[]
  onChange: (value: AnalysisCharacter[]) => void
  // The next subject as typed. The review waits for it before publishing and asks before it closes.
  subject: string
  onSubject: (subject: string) => void
  label: string
  hintId: string
}) {
  const { messages, t } = useI18n()
  const r = messages.review
  const catalog = useCharacterCatalog()
  return (
    <div role="group" aria-label={label} aria-describedby={hintId} className="flex flex-col gap-2">
      {value.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {value.map((character, index) => (
            <li key={index} className="flex items-center gap-2">
              {character.characterId !== null && (
                <span className="flex min-h-8 min-w-0 flex-1 items-center">
                  <CharacterIdentity
                    character={character}
                    entry={catalog.entryOf(character.characterId)}
                  />
                </span>
              )}
              {character.characterId === null && (
                <Input
                  size="sm"
                  value={character.name}
                  onChange={(event) =>
                    onChange(value.with(index, { ...character, name: event.target.value }))
                  }
                  aria-label={t(r.subjectName, { number: subjectNumber(value, index) })}
                  className="h-8 flex-1 px-2"
                />
              )}
              <Button
                size="icon"
                variant="ghost"
                aria-label={t(r.removeCharacter, { name: character.name })}
                onClick={() => onChange(value.filter((_, at) => at !== index))}
              >
                <X aria-hidden className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          const name = subject.trim()
          if (name === '') return
          onChange([...value, { name, characterId: null, variantId: null }])
          onSubject('')
        }}
      >
        <Input
          size="sm"
          value={subject}
          onChange={(event) => onSubject(event.target.value)}
          aria-label={r.addSubject}
          placeholder={r.addSubject}
          className="h-8 flex-1 px-2"
          autoFocus
        />
        <Button size="sm" type="submit" disabled={subject.trim() === ''}>
          <Plus aria-hidden className="size-3.5" />
          {r.addSubjectAction}
        </Button>
      </form>
    </div>
  )
}
