import { Layers } from 'lucide-react'
import { useHoverFocus } from '../../hooks/app/use-hover-focus'
import { useI18n } from '../../hooks/app/use-i18n'
import { routeHref } from '../../hooks/app/use-route'
import type { CharacterEntry } from '../../utils/characters/character-entries'
import { formatList } from '../../utils/i18n/format'
import { CharacterPhoto } from './character-photo'
import { SpeciesTag } from './species-tag'

// One entry of the directory: the character's photo, its name and species, the other names it
// goes by, then how many stickers show it and which collections suggest it. The card opens it.
export function CharacterCard({ entry }: { entry: CharacterEntry }) {
  const { messages, locale, t } = useI18n()
  const m = messages.characters
  const { active, bind } = useHoverFocus()
  const { character, collections } = entry
  let suggested = m.notCollected
  if (collections.length > 0)
    suggested = formatList(
      collections.map((collection) => collection.name),
      locale,
    )
  return (
    <a
      href={routeHref('characters', { character: character.id })}
      className="group flex h-full flex-col rounded-panel bg-paper p-2 shadow-page transition-shadow duration-150 hover:shadow-float"
      {...bind}
    >
      <CharacterPhoto sticker={entry.photo} size="card" animate={active} />
      <span className="flex flex-1 flex-col gap-1 px-2 pt-3 pb-2">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h2 className="line-clamp-2 font-display text-heading break-words">{character.name}</h2>
          {character.species && <SpeciesTag species={character.species} />}
        </span>
        {character.aliases.length > 0 && (
          <span className="line-clamp-1 text-small break-words text-muted">
            {t(m.aka, { names: formatList(character.aliases, locale) })}
          </span>
        )}
        <span className="mt-auto flex flex-col gap-0.5 pt-1 text-small text-muted">
          <span>{t(m.stickers, { count: entry.linked.length })}</span>
          <span className="flex min-w-0 items-center gap-1.5">
            <Layers aria-hidden className="size-3.5 shrink-0 text-faint" />
            <span className="truncate">{suggested}</span>
          </span>
        </span>
      </span>
    </a>
  )
}
