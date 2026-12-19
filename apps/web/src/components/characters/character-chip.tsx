import { useI18n } from '../../hooks/app/use-i18n'
import { routeHref } from '../../hooks/app/use-route'
import type { CharacterEntry } from '../../utils/characters/character-entries'
import { CharacterPhoto } from './character-photo'

// A character as a small sand pill: its photo, its name and how many of the stickers at hand
// show it. It opens the character's profile.
export function CharacterChip({ entry, count }: { entry: CharacterEntry; count: number }) {
  const { messages, t } = useI18n()
  const { character } = entry
  return (
    <a
      href={routeHref('characters', { character: character.id })}
      aria-label={t(messages.characters.onStickers, { name: character.name, count })}
      className="flex min-h-7 min-w-0 items-center gap-1.5 rounded-full bg-sunken py-0.5 pr-2.5 pl-0.5 text-small font-semibold text-ink transition-colors duration-150 hover:bg-line-strong/60"
    >
      <CharacterPhoto sticker={entry.photo} size="chip" />
      <span className="min-w-0 break-words">{character.name}</span>
      <span className="text-data text-muted">{count}</span>
    </a>
  )
}
