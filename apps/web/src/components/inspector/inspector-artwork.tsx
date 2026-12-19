import type { Sticker } from '../../types/api'
import { catalogCode } from '../../utils/sticker/catalog-code'
import { StickerArt } from '../sticker/sticker-art'

// The selected sticker plays at full size, lifted off its slot.
export function InspectorArtwork({ sticker }: { sticker: Sticker }) {
  return (
    <div className="mx-5 flex aspect-square items-center justify-center rounded-slot slot p-6">
      <div data-lifted className="flex size-full items-center justify-center">
        <div className="flex size-full sticker-float items-center justify-center">
          <StickerArt art={sticker} animate label={catalogCode(sticker.digest)} />
        </div>
      </div>
    </div>
  )
}
