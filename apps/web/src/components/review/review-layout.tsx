import type { ReactNode } from 'react'
import type { Sticker } from '../../types/api'
import { ReviewArtwork } from './review-artwork'

// The artwork beside the versions it compares, pinned while they scroll.
export function ReviewLayout({ sticker, children }: { sticker: Sticker; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-4 md:flex-row md:items-start md:gap-6">
      <ReviewArtwork sticker={sticker} />
      <div className="flex min-w-0 flex-1 flex-col gap-4">{children}</div>
    </div>
  )
}
