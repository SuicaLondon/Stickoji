import { canEditCatalog } from '../dashboard'
import { CharacterDirectory } from '../components/characters/character-directory'
import { CharacterEditor } from '../components/characters/character-editor'
import { CharacterProfile } from '../components/characters/character-profile'
import { ProfileSkeleton } from '../components/characters/profile-skeleton'
import { useRoute } from '../hooks/app/use-route'
import { useCharacterCatalog } from '../hooks/characters/use-character-catalog'

// The directory of characters, a new character, or the one that the link names, to read or to
// edit. A link to a character that no longer exists leads to the directory.
export function CharactersPage() {
  const { params } = useRoute()
  const catalog = useCharacterCatalog()
  const id = params.get('character')
  if (canEditCatalog && id === 'new')
    return (
      <CharacterEditor
        character={undefined}
        origin={{ collectionId: params.get('collection'), stickerId: params.get('sticker') }}
        collections={catalog.collections}
      />
    )
  if (id === null) return <CharacterDirectory catalog={catalog} />
  const entry = catalog.entryOf(id)
  if (canEditCatalog && entry && params.has('edit'))
    return (
      <CharacterEditor
        key={entry.character.id}
        character={entry.character}
        origin={{ collectionId: null, stickerId: null }}
        collections={catalog.collections}
      />
    )
  if (entry) return <CharacterProfile entry={entry} />
  if (catalog.entries === undefined && !catalog.failed) return <ProfileSkeleton />
  return <CharacterDirectory catalog={catalog} />
}
