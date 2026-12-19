import { ChevronLeft, PenLine } from 'lucide-react'
import { useEffect, type RefObject } from 'react'
import { canEditCatalog } from '../../dashboard'
import { useI18n } from '../../hooks/app/use-i18n'
import { routeHref } from '../../hooks/app/use-route'
import type { CharacterEntry } from '../../utils/characters/character-entries'
import { formatList } from '../../utils/i18n/format'
import { ButtonLink } from '../ui/button-link'
import { CharacterFacts } from './character-facts'
import { CharacterPhoto } from './character-photo'
import { SpeciesTag } from './species-tag'

// The top of a character's page: its photo, name, species and other names, then what it appears
// on. The card that opened the page is gone, so focus moves to the name, as on a collection page.
export function ProfileHeader({
  entry,
  headingRef,
}: {
  entry: CharacterEntry
  headingRef: RefObject<HTMLHeadingElement | null>
}) {
  const { messages, locale, t } = useI18n()
  const m = messages.characters
  const { character } = entry
  useEffect(() => {
    if (navigator.userActivation.hasBeenActive) headingRef.current?.focus()
  }, [headingRef])
  return (
    <header className="flex flex-col items-start gap-2">
      <ButtonLink href={routeHref('characters')} variant="ghost" size="sm" className="-ml-2 pl-2">
        <ChevronLeft aria-hidden className="size-4" />
        {m.back}
      </ButtonLink>
      <div className="flex w-full flex-wrap items-center gap-x-5 gap-y-4">
        <div className="flex min-w-0 flex-1 basis-80 items-center gap-4 sm:gap-5">
          <span className="rounded-panel bg-paper p-2 shadow-page">
            <CharacterPhoto sticker={entry.photo} size="page" />
          </span>
          <div className="flex min-w-0 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h1
                ref={headingRef}
                tabIndex={-1}
                className="max-w-full rounded-control font-display text-display text-balance break-words outline-offset-4"
              >
                {character.name}
              </h1>
              {character.species && <SpeciesTag species={character.species} />}
            </div>
            {character.aliases.length > 0 && (
              <p className="text-body break-words text-muted">
                {t(m.aka, { names: formatList(character.aliases, locale) })}
              </p>
            )}
            <CharacterFacts entry={entry} />
          </div>
        </div>
        {canEditCatalog && (
          <ButtonLink
            href={routeHref('characters', { character: character.id, edit: 'profile' })}
            className="max-sm:w-full"
          >
            <PenLine aria-hidden className="size-4" />
            {m.edit}
          </ButtonLink>
        )}
      </div>
    </header>
  )
}
