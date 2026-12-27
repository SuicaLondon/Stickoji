import { useEffect, useState } from 'react'
import { canEditCatalog } from '../dashboard'
import { CharacterDirectory } from '../components/characters/character-directory'
import { CharacterEditor } from '../components/characters/character-editor'
import { CharacterProfile } from '../components/characters/character-profile'
import { ProfileSkeleton } from '../components/characters/profile-skeleton'
import { routeHref, useRoute } from '../hooks/app/use-route'
import { leaveFor } from '../hooks/app/use-unsaved'
import { useCharacterCatalog } from '../hooks/characters/use-character-catalog'

// The directory of characters, a new character, or the one that the link names, to read or to
// edit. A link to a character that does not exist shows the directory. One that is deleted while
// it is open gives up its address too.
export function CharactersPage() {
  const { params } = useRoute()
  const catalog = useCharacterCatalog()
  const id = params.get('character')
  const entry = catalog.entryOf(id)
  // The list may not have a character made elsewhere yet, so only one that was here can be gone.
  const [found, setFound] = useState<string>()
  if (entry && entry.character.id !== found) setFound(entry.character.id)
  const gone = id === found && catalog.entries !== undefined && !entry

  useEffect(() => {
    if (gone) leaveFor(routeHref('characters'), 'replace')
  }, [gone])

  if (canEditCatalog && id === 'new')
    return (
      <CharacterEditor
        key={params.get('sticker')}
        character={undefined}
        origin={{ collectionId: params.get('collection'), stickerId: params.get('sticker') }}
        collections={catalog.collections}
      />
    )
  if (id === null) return <CharacterDirectory catalog={catalog} />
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
