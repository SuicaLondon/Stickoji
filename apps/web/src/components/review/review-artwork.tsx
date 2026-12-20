import type { Sticker } from '../../types/api'
import { catalogCode } from '../../utils/sticker/catalog-code'
import { PlaybackButton } from '../sticker/playback-button'
import { StickerArt } from '../sticker/sticker-art'

// The sticker stays in view while its versions are compared: a column beside them from the md
// breakpoint, and a small slot pinned above them on a phone. A sticky offset counts from inside
// the sheet's padding, so on a phone the bar pins one padding higher, flush with the title.
export function ReviewArtwork({ sticker }: { sticker: Sticker }) {
  const code = catalogCode(sticker.digest)
  return (
    <div className="sticky -top-4 z-10 -mx-5 -mt-4 flex items-center gap-3 border-b border-line bg-paper px-5 py-2 md:top-0 md:mx-0 md:mt-0 md:w-52 md:shrink-0 md:flex-col md:items-stretch md:gap-2 md:border-0 md:p-0">
      <div className="flex size-16 shrink-0 items-center justify-center rounded-slot slot p-1.5 md:aspect-square md:size-auto md:p-4">
        <StickerArt art={sticker} animate label={code} />
      </div>
      <div className="flex flex-1 items-center justify-between gap-2">
        <p className="font-mono text-data text-muted">{code}</p>
        {sticker.moving && <PlaybackButton />}
      </div>
    </div>
  )
}
