import { useRef, type ReactNode } from 'react'
import { useHoverCard } from '../../hooks/app/use-hover-card'
import { routeHref } from '../../hooks/app/use-route'
import type { CharacterEntry } from '../../utils/characters/character-entries'
import { cn } from '../../utils/shared/cn'
import { CharacterPreview } from './character-preview'

// A character's name in a side panel, linking to its profile. Resting the pointer on it or
// focusing it from the keyboard previews the character beside the panel, so the characters on a
// sticker can be told apart without leaving it. The preview follows the link in the markup, so
// the link goes where a block may follow, such as a list item or a definition.
export function CharacterLink({
  entry,
  className,
  children,
}: {
  entry: CharacterEntry
  className?: string
  children: ReactNode
}) {
  const link = useRef<HTMLAnchorElement>(null)
  const preview = useHoverCard(link)
  return (
    <>
      <a
        ref={link}
        href={routeHref('characters', { character: entry.character.id })}
        aria-describedby={preview.describedBy}
        {...preview.trigger}
        className={cn(
          'rounded-control break-words underline decoration-line-strong underline-offset-2 hover:decoration-ink',
          className,
        )}
      >
        {children}
      </a>
      {preview.open && <CharacterPreview entry={entry} card={preview.card} />}
    </>
  )
}
