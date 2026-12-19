import { useRef } from 'react'
import type { CharacterEntry } from '../../utils/characters/character-entries'
import { ProfileAbout } from './profile-about'
import { ProfileHeader } from './profile-header'
import { ProfileIdentification } from './profile-identification'
import { ProfileVariants } from './profile-variants'
import { ProfileStickers } from './profile-stickers'

// One character's page: who it is for people, what analysis looks for, and every sticker it is
// on. Editing happens on its own page, so reading the profile never risks a change.
export function CharacterProfile({ entry }: { entry: CharacterEntry }) {
  const heading = useRef<HTMLHeadingElement>(null)
  return (
    <div className="flex flex-col gap-4 px-5 py-5 lg:px-8 lg:pb-8">
      <ProfileHeader entry={entry} headingRef={heading} />
      <div className="grid gap-4 lg:grid-cols-2">
        <ProfileAbout entry={entry} />
        <ProfileIdentification entry={entry} />
      </div>
      <ProfileVariants entry={entry} key={entry.character.id} />
      <ProfileStickers entry={entry} />
    </div>
  )
}
