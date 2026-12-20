import { useState } from 'react'
import type { Collection } from '../../types/api'
import type { CharacterEntry } from '../../utils/characters/character-entries'
import { useMembership } from '../collections/use-membership'
import { useCharacterCatalog } from './use-character-catalog'
import { useLinkCharacter } from './use-characters'

// The characters a collection suggests to analysis, the ones it could still link, and which of
// its stickers each one is on. The last unlinked character stays at hand, so its stickers here
// can lose it too, as a separate step.
export function useCollectionCharacters(collection: Collection) {
  const catalog = useCharacterCatalog({ refetchOnMount: false })
  const { scopes } = useMembership({ refetchOnMount: false })
  const link = useLinkCharacter()
  const [unlinkedId, setUnlinkedId] = useState<string>()
  const entries = catalog.entries ?? []
  const scope = scopes.get(collection.id) ?? new Set<string>()
  const inCollection = (entry: CharacterEntry) =>
    entry.character.collectionIds.includes(collection.id)
  const appearancesHere = (entry: CharacterEntry) =>
    entry.linked.filter((appearance) => scope.has(appearance.sticker.id))
  const unlinked = catalog.entryOf(unlinkedId ?? null)
  return {
    loaded: catalog.entries !== undefined,
    failed: catalog.failed,
    hasCharacters: entries.length > 0,
    linked: entries.filter(inCollection),
    others: entries.filter((entry) => !inCollection(entry)),
    appearancesHere,
    link,
    busyId: busyIdOf(link),
    connect(characterId: string) {
      setUnlinkedId(undefined)
      link.mutate({ characterId, collectionId: collection.id, linked: true })
    },
    disconnect(characterId: string) {
      link.mutate(
        { characterId, collectionId: collection.id, linked: false },
        { onSuccess: () => setUnlinkedId(characterId) },
      )
    },
    // Linking it again makes the note moot.
    unlinked: stillUnlinked(unlinked, collection),
  }
}

function stillUnlinked(entry: CharacterEntry | undefined, collection: Collection) {
  if (entry === undefined || entry.character.collectionIds.includes(collection.id)) return undefined
  return entry
}

function busyIdOf(link: ReturnType<typeof useLinkCharacter>) {
  if (!link.isPending) return undefined
  return link.variables.characterId
}
