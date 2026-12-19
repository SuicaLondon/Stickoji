import type { Artwork } from '../../types/api'
import { cn } from '../../utils/shared/cn'
import { StickerArt } from './sticker-art'

// A filling slot takes the width its parent gives it. It previews artwork before an import, so
// the art floats as it does on a library tile.
const sizes = {
  sm: { box: 'size-10', art: undefined },
  md: { box: 'size-12', art: undefined },
  lg: { box: 'size-16 p-1.5', art: undefined },
  fill: { box: 'aspect-square min-h-0 w-full p-2 sm:p-3', art: 'sticker-float' },
}

// An album slot for list rows, table cells, set photos and import previews. Without artwork it
// stays empty. Outside the library and collections, `animate` controls playback.
export function StickerThumb({
  art,
  size = 'sm',
  label = '',
  animate = false,
}: {
  art?: Artwork
  size?: keyof typeof sizes
  label?: string
  animate?: boolean
}) {
  return (
    <span
      className={cn(
        'flex shrink-0 items-center justify-center rounded-control slot p-1',
        sizes[size].box,
      )}
    >
      {art && <StickerArt art={art} label={label} animate={animate} className={sizes[size].art} />}
    </span>
  )
}
