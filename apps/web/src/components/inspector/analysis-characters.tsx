import { Fragment, type ReactNode } from 'react'
import { useI18n } from '../../hooks/app/use-i18n'
import { useCharacterCatalog } from '../../hooks/characters/use-character-catalog'
import type { Analysis } from '../../types/api'
import { CharacterLink } from '../characters/character-link'
import { EmptyValue } from '../ui/empty-value'

// The characters an analysis named, joined like its other lists. A name it matched to a profile
// links to that profile and previews it; any other name is the subject it saw, such as "cat".
export function AnalysisCharacters({ data }: { data: Analysis }) {
  const { messages } = useI18n()
  const catalog = useCharacterCatalog()
  if (data.characters.length === 0) return <EmptyValue>{messages.common.none}</EmptyValue>
  return (
    <>
      {data.characters.map((name, index) => {
        const entry = catalog.entryOf(data.characterIds?.[index] ?? null)
        let value: ReactNode = name
        if (entry !== undefined) value = <CharacterLink entry={entry}>{name}</CharacterLink>
        return (
          <Fragment key={index}>
            {index > 0 && ' · '}
            {value}
          </Fragment>
        )
      })}
    </>
  )
}
