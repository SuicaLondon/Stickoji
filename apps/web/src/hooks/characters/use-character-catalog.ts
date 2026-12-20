import { useMemo } from 'react'
import { characterEntries } from '../../utils/characters/character-entries'
import { combinedRetry } from '../../utils/shared/combined-retry'
import { useCollections, useSets, type CatalogReadOptions } from '../collections/use-collections'
import { useStickers } from '../sticker/use-stickers'
import { useCharacterBindings, useCharacters } from './use-characters'

// Every character with its photo, stickers, sets and collections. The entries stay undefined
// until the profiles, their bindings and the library they point at have all loaded.
export function useCharacterCatalog(options?: CatalogReadOptions) {
  const characters = useCharacters()
  const bindings = useCharacterBindings()
  const stickers = useStickers()
  const sets = useSets(options)
  const collections = useCollections(options)
  const entries = useMemo(() => {
    if (!characters.data || !bindings.data || !stickers.data || !sets.data || !collections.data)
      return undefined
    return characterEntries({
      characters: characters.data,
      bindings: bindings.data,
      stickers: stickers.data,
      sets: sets.data,
      collections: collections.data,
    })
  }, [characters.data, bindings.data, stickers.data, sets.data, collections.data])
  return {
    entries,
    bindings: bindings.data ?? [],
    collections: collections.data ?? [],
    entryOf: (id: string | null) => entries?.find((entry) => entry.character.id === id),
    failed: combinedRetry([characters, bindings, stickers, sets, collections]),
    // The profiles and their bindings alone, for a screen that reports the library's own lists.
    profilesFailed: combinedRetry([characters, bindings]),
  }
}

export type CharacterCatalogState = ReturnType<typeof useCharacterCatalog>
