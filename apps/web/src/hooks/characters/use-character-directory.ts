import { useState } from 'react'
import { filterCharacters, type CharacterFilter } from '../../utils/characters/character-filter'
import type { CharacterCatalogState } from './use-character-catalog'

// The directory's search text and filter, and the characters that pass both.
export function useCharacterDirectory(catalog: CharacterCatalogState) {
  const [filter, setFilter] = useState<CharacterFilter>('all')
  const [text, setText] = useState('')
  const entries = catalog.entries ?? []
  return {
    entries,
    filter,
    setFilter,
    text,
    setText,
    shown: filterCharacters(entries, filter, text),
  }
}
