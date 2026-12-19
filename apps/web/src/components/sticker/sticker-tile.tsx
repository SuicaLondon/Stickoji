import { readOnlyPreview } from '../../api/client'
import { useHoverFocus } from '../../hooks/app/use-hover-focus'
import type { Artwork } from '../../types/api'
import { catalogCode } from '../../utils/sticker/catalog-code'
import { StatusMark, type Status } from '../ui/status-mark'
import { StickerArt } from './sticker-art'

type Props = {
  art: Artwork
  // Set on library tiles so focus can return to the tile that opened the inspector.
  id?: string
  status?: Status
  lettering?: string
  label: string
  selected?: boolean
  onSelect?: () => void
}

// An album slot: the artwork floats above a sunken slot, with its catalog number and status
// beneath it. Hover lifts it; selection lifts it higher and rings the slot in cover red.
export function StickerTile({ art, id, status, lettering, label, selected, onSelect }: Props) {
  const { active, bind } = useHoverFocus()
  const showText = readOnlyPreview && lettering
  return (
    <button
      type="button"
      data-sticker={id}
      onClick={onSelect}
      aria-pressed={selected}
      aria-label={label}
      className="group relative flex aspect-square w-full flex-col rounded-slot p-1 text-left transition-colors duration-150 not-aria-pressed:hover:bg-canvas focus-visible:outline-offset-4 focus-visible:outline-ink aria-pressed:bg-cover-soft aria-pressed:ring-2 aria-pressed:ring-cover"
      {...bind}
    >
      <span className="relative flex min-h-0 flex-1 items-center justify-center rounded-control slot p-3">
        {showText && (
          <span className="line-clamp-3 text-center text-small font-semibold wrap-anywhere">
            {lettering}
          </span>
        )}
        {!showText && (
          <span className="flex size-full sticker-float items-center justify-center">
            <StickerArt art={art} animate={active} label="" />
          </span>
        )}
      </span>
      <span className="flex h-7 items-center gap-1.5 px-1.5">
        <span className="font-mono text-data text-muted">{catalogCode(art.digest)}</span>
        {art.moving && (
          <span className="text-data font-bold text-faint uppercase">{art.format}</span>
        )}
        {status && <StatusMark status={status} iconOnly className="ml-auto" />}
      </span>
      {lettering && !readOnlyPreview && (
        <span className="pointer-events-none absolute inset-x-2.5 top-2.5 truncate rounded-full bg-ink/85 px-2.5 py-0.5 text-small font-semibold text-paper opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100">
          {lettering}
        </span>
      )}
    </button>
  )
}
