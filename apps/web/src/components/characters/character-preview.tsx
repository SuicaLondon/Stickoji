import type { HoverCardProps } from '../../hooks/app/use-hover-card'
import { useI18n } from '../../hooks/app/use-i18n'
import type { CharacterEntry } from '../../utils/characters/character-entries'
import { formatList } from '../../utils/i18n/format'
import { CharacterPhoto } from './character-photo'
import { SpeciesTag } from './species-tag'

// How a character looks, to tell it apart on a sticker without leaving the sticker: its photo at
// page size, its names and species, the visual features analysis knows it by, and how many
// stickers and sets show it. It is a hover card, so it holds nothing to press. It keeps the page's
// language inside analysis output, which is always English.
export function CharacterPreview({ entry, card }: { entry: CharacterEntry; card: HoverCardProps }) {
  const { messages, locale, t } = useI18n()
  const m = messages.characters
  const { character } = entry
  let features = <p className="line-clamp-5 break-words">{character.visualFeatures}</p>
  if (character.visualFeatures === '') features = <p className="text-muted">{m.noVisualFeatures}</p>
  return (
    <div
      {...card}
      lang={locale}
      className="fixed z-30 flex gap-3 rounded-panel bg-paper p-2 text-small shadow-float transition duration-150 ease-out-quart motion-reduce:transition-none starting:scale-98 starting:opacity-0"
    >
      <CharacterPhoto sticker={entry.photo} size="page" animate />
      <div className="flex min-w-0 flex-1 flex-col gap-1 py-1.5 pr-2">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-display text-title break-words">{character.name}</span>
          {character.species && <SpeciesTag species={character.species} />}
        </p>
        {character.aliases.length > 0 && (
          <p className="line-clamp-2 break-words text-muted">
            {t(m.aka, { names: formatList(character.aliases, locale) })}
          </p>
        )}
        {features}
        <p className="mt-auto pt-1 text-data text-muted">
          {t(m.stickers, { count: entry.linked.length })} · {t(m.sets, { count: entry.setCount })}
        </p>
      </div>
    </div>
  )
}
