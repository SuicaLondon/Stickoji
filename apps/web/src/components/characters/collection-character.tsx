import { Unlink } from 'lucide-react'
import { canEditCatalog } from '../../dashboard'
import { useI18n } from '../../hooks/app/use-i18n'
import { routeHref } from '../../hooks/app/use-route'
import type { CharacterEntry } from '../../utils/characters/character-entries'
import { Button } from '../ui/button'
import { CharacterPhoto } from './character-photo'

// A character this collection suggests to analysis, with how many of the collection's stickers
// show it. Unlinking only stops the suggestion, so it needs no confirmation.
export function CollectionCharacter({
  entry,
  here,
  busy,
  onUnlink,
}: {
  entry: CharacterEntry
  here: number
  busy: boolean
  onUnlink: () => void
}) {
  const { messages, t } = useI18n()
  const m = messages.characters.collection
  const { character } = entry
  const label = t(m.unlink, { name: character.name })
  return (
    <li className="flex items-center gap-3 rounded-slot border border-line p-2">
      <CharacterPhoto sticker={entry.photo} size="row" />
      <div className="flex min-w-0 flex-1 flex-col">
        <a
          href={routeHref('characters', { character: character.id })}
          className="self-start rounded-control font-semibold break-words underline decoration-line-strong underline-offset-2 hover:decoration-ink"
        >
          {character.name}
        </a>
        <span className="text-data text-muted">{t(m.here, { count: here })}</span>
      </div>
      <Button
        size="icon"
        disabled={!canEditCatalog}
        variant="ghost"
        aria-label={label}
        title={label}
        busy={busy}
        busyLabel=""
        onClick={onUnlink}
      >
        <Unlink aria-hidden className="size-4" />
      </Button>
    </li>
  )
}
