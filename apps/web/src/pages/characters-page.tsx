import { useEffect, useState } from 'react'
import { canEditCatalog } from '../dashboard'
import { CharacterDirectory } from '../components/characters/character-directory'
import { CharacterEditor } from '../components/characters/character-editor'
import { CharacterProfile } from '../components/characters/character-profile'
import { ProfileSkeleton } from '../components/characters/profile-skeleton'
import { routeHref, useRoute } from '../hooks/app/use-route'
import { leaveFor } from '../hooks/app/use-unsaved'
import { useCharacterCatalog } from '../hooks/characters/use-character-catalog'
import { useCharacters } from '../hooks/characters/use-characters'

// The directory of characters, a new character, or the one that the link names, to read or to
// edit. A link to a character that no longer exists leads to the directory.
export function CharactersPage() {
  const { params } = useRoute()
  const catalog = useCharacterCatalog()
  const { data: characters, isSuccess, isFetching } = useCharacters()
  const id = params.get('character')
  // App opens another page for another character, but this one can render first with that address.
  // Its older list must not decide that the character does not exist.
  const [opened] = useState(id)

  // Replace the link only once the characters have loaded successfully.
  useEffect(() => {
    if (opened === null || opened === 'new' || !isSuccess || isFetching) return
    if (!characters.some((character) => character.id === opened))
      leaveFor(routeHref('characters'), 'replace')
  }, [opened, characters, isSuccess, isFetching])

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
