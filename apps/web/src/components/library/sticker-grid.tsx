import type { AnalysisState } from '../../hooks/queue/use-analysis-state'
import type { Sticker } from '../../types/api'
import type { FilterContext } from '../../utils/library/sticker-filter'
import { catalogCode } from '../../utils/sticker/catalog-code'
import { StickerTile } from '../sticker/sticker-tile'

// What every library tile needs besides its sticker.
export type TileContext = {
  analysis: AnalysisState
  // The finished analysis of each sticker, for its lettering.
  analyses: FilterContext['analyses']
  selectedId: string | undefined
  onSelect: (id: string) => void
}

type Props = TileContext & { stickers: Sticker[]; labelledBy: string }

// The third level of the library: album slots, each named by its catalog code and lettering. A
// tile keeps a narrow margin around its slot for the selection ring, so the grid is pulled out
// by as much and its slots line up with the heading above.
export function StickerGrid({
  stickers,
  labelledBy,
  analysis,
  analyses,
  selectedId,
  onSelect,
}: Props) {
  return (
    <ul aria-labelledby={labelledBy} className="-mx-1 grid grid-cols-tiles gap-2">
      {stickers.map((sticker) => {
        const lettering = analyses.get(sticker.id)?.text
        return (
          <li key={sticker.id} className="flex">
            <StickerTile
              art={sticker}
              id={sticker.id}
              status={analysis.statusOf(sticker)}
              lettering={lettering}
              label={[catalogCode(sticker.digest), lettering].filter(Boolean).join(' ')}
              selected={sticker.id === selectedId}
              onSelect={() => onSelect(sticker.id)}
            />
          </li>
        )
      })}
    </ul>
  )
}
