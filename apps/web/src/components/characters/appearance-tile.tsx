import { Undo2, X } from 'lucide-react'
import { canEditCatalog } from '../../dashboard'
import { useI18n } from '../../hooks/app/use-i18n'
import { routeHref } from '../../hooks/app/use-route'
import type { BindStickers } from '../../hooks/characters/use-characters'
import type { Character } from '../../types/api'
import type { Appearance } from '../../utils/characters/character-entries'
import { removalMode } from '../../utils/characters/sticker-identities'
import { cn } from '../../utils/shared/cn'
import { catalogCode } from '../../utils/sticker/catalog-code'
import { MemberSlot } from '../collections/member-slot'
import { Button } from '../ui/button'
import { BindingMark } from './binding-mark'

// One sticker that shows the character. The artwork opens it in the library; the corner removes
// the character from it, on hover and focus as on a collection's page. A removed sticker stays,
// faded, with a way back to the AI result.
export function AppearanceTile({
  appearance,
  character,
  bind,
}: {
  appearance: Appearance
  character: Character
  bind: BindStickers
}) {
  const { messages, t } = useI18n()
  const m = messages.characters
  const { sticker, binding } = appearance
  const excluded = binding.manual === 'exclude'
  const code = catalogCode(sticker.digest)
  let label = t(m.exclude, { name: character.name, code })
  let mode = removalMode(binding)
  let Icon = X
  if (excluded) {
    label = t(m.restore, { code })
    mode = 'inherit'
    Icon = Undo2
  }
  return (
    <li className="group/tile relative flex">
      <a
        href={routeHref('library', { sticker: sticker.id })}
        className="group flex w-full rounded-control"
      >
        <MemberSlot
          sticker={sticker}
          excluded={excluded}
          excludedLabel={m.excludedMark}
          mark={<BindingMark binding={binding} />}
        />
      </a>
      <Button
        size="corner"
        disabled={!canEditCatalog}
        aria-label={label}
        title={label}
        busy={bind.isPending && bind.variables.stickerIds.includes(sticker.id)}
        busyLabel=""
        onClick={() => bind.mutate({ characterId: character.id, stickerIds: [sticker.id], mode })}
        className={cn(
          'absolute top-1 right-1 text-muted transition hover:text-ink',
          !excluded &&
            'opacity-0 group-focus-within/tile:opacity-100 group-hover/tile:opacity-100 aria-busy:opacity-100 pointer-coarse:opacity-100',
        )}
      >
        <Icon aria-hidden className="size-3.5" />
      </Button>
    </li>
  )
}
