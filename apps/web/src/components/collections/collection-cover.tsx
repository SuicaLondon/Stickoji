import { Layers } from 'lucide-react'
import type { CollectionPage } from '../../utils/collections/collection-pages'
import { cn } from '../../utils/shared/cn'
import { StickerArt } from '../sticker/sticker-art'

// On a shelf card the photo fills the card, on the collection's own page it leads the title, and
// in the library it sits in the title row.
const sizes = {
  card: 'aspect-square w-full p-5 sm:p-6',
  page: 'size-20 p-2.5 sm:size-28 sm:p-4',
  row: 'size-12 rounded-control p-1.5',
}

// A collection's photo: one of its stickers, floating in a slot. An empty collection keeps a
// dashed slot waiting for its first sticker, and one whose contents are unknown a plain slot.
export function CollectionCover({
  page,
  size,
  animate,
}: {
  page: CollectionPage | undefined
  size: keyof typeof sizes
  animate?: boolean
}) {
  const art = page?.cover
  const empty = page !== undefined && art === undefined
  return (
    <span
      className={cn(
        'flex min-h-0 shrink-0 items-center justify-center rounded-slot slot',
        sizes[size],
        empty && 'border-2 border-dashed border-line-strong',
      )}
    >
      {empty && <Layers aria-hidden className="size-6 text-faint" />}
      {art && (
        <span className="flex size-full min-h-0 sticker-float items-center justify-center">
          <StickerArt art={art} animate={animate} label="" />
        </span>
      )}
    </span>
  )
}
