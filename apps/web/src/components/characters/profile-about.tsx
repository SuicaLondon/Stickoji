import { useId } from 'react'
import { useI18n } from '../../hooks/app/use-i18n'
import { routeHref } from '../../hooks/app/use-route'
import type { CharacterEntry } from '../../utils/characters/character-entries'
import { Detail } from '../ui/detail'
import { Hint } from '../ui/hint'
import { Panel } from '../ui/panel'

// What people should know about the character: its story and use, then the facts that place it.
export function ProfileAbout({ entry }: { entry: CharacterEntry }) {
  const { messages } = useI18n()
  const m = messages.characters
  const headingId = useId()
  const { character, collections } = entry
  return (
    <Panel as="section" aria-labelledby={headingId} className="flex flex-col gap-4 p-5">
      <h2 id={headingId} className="font-display text-title">
        {m.profile}
      </h2>
      {character.description && (
        <p className="text-body break-words whitespace-pre-line">{character.description}</p>
      )}
      {!character.description && <Hint tone="faint">{m.noDescription}</Hint>}
      <Detail label={m.collections}>
        {collections.length === 0 && <p className="text-body text-muted">{m.notCollected}</p>}
        {collections.length > 0 && (
          <ul className="flex flex-wrap gap-x-3 gap-y-1">
            {collections.map((collection) => (
              <li key={collection.id}>
                <a
                  href={routeHref('collections', { collection: collection.id })}
                  className="rounded-control text-body font-semibold text-cover-deep underline-offset-2 hover:underline"
                >
                  {collection.name}
                </a>
              </li>
            ))}
          </ul>
        )}
      </Detail>
    </Panel>
  )
}
