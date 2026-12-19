import { X } from 'lucide-react'
import { useI18n } from '../../hooks/app/use-i18n'
import type { Sticker } from '../../types/api'
import { catalogCode } from '../../utils/sticker/catalog-code'
import { StickerThumb } from './sticker-thumb'

// The chosen stickers in the order they were chosen, each with a way to let it go, so a choice
// can be reviewed without scrolling back to it.
export function ChoiceTray({
  chosen,
  onRemove,
}: {
  chosen: Sticker[]
  onRemove: (id: string) => void
}) {
  const { messages, t } = useI18n()
  const m = messages.characters.picker
  if (chosen.length === 0) return <p className="mr-auto text-small text-muted">{m.none}</p>
  return (
    <ul className="mr-auto flex max-w-full gap-1.5 overflow-x-auto p-1">
      {chosen.map((sticker) => (
        <li key={sticker.id} className="relative flex shrink-0">
          <StickerThumb art={sticker} size="md" />
          <button
            type="button"
            aria-label={t(m.remove, { code: catalogCode(sticker.digest) })}
            title={t(m.remove, { code: catalogCode(sticker.digest) })}
            onClick={() => onRemove(sticker.id)}
            className="absolute -top-1 -right-1 flex size-5 items-center justify-center rounded-full border border-line-strong bg-paper text-muted hover:text-ink"
          >
            <X aria-hidden className="size-3" />
          </button>
        </li>
      ))}
    </ul>
  )
}
