import { Smile } from 'lucide-react'
import { memo } from 'react'
import type { Sticker } from '../../types/api'
import { cn } from '../../utils/shared/cn'
import { StickerArt } from '../sticker/sticker-art'

// On a directory card the photo fills the card, on the profile it leads the name, in lists it
// sits in the row, and in a chip it is a small token. The sticker keeps its identity until it
// changes, so a refresh of the library leaves unchanged photos alone.
const sizes = {
  card: { box: 'aspect-square w-full rounded-slot p-5 sm:p-6', mark: 'size-8' },
  page: { box: 'size-20 rounded-slot p-2.5 sm:size-28 sm:p-4', mark: 'size-7' },
  row: { box: 'size-12 rounded-control p-1.5', mark: 'size-5' },
  chip: { box: 'size-6 rounded-full p-0.5', mark: 'size-3.5' },
}

// A character is known by one of its stickers, floating in a slot. Without any sticker yet, a
// dashed slot waits for one; while the library loads the slot stays plain.
export const CharacterPhoto = memo(function CharacterPhoto({
  sticker,
  size,
  animate,
  pending = false,
}: {
  sticker: Sticker | undefined
  size: keyof typeof sizes
  animate?: boolean
  pending?: boolean
}) {
  const empty = sticker === undefined && !pending
  return (
    <span
      className={cn(
        'flex min-h-0 shrink-0 items-center justify-center slot',
        sizes[size].box,
        empty && 'border-2 border-dashed border-line-strong',
        empty && size === 'chip' && 'border',
      )}
    >
      {empty && <Smile aria-hidden className={cn('text-faint', sizes[size].mark)} />}
      {sticker && (
        <span className="flex size-full min-h-0 sticker-float items-center justify-center">
          <StickerArt art={sticker} animate={animate} label="" />
        </span>
      )}
    </span>
  )
})
