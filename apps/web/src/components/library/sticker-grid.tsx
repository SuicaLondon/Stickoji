import { memo } from 'react'
import { useNearScrollArea } from '../../hooks/app/use-near-scroll-area'
import type { AnalysisState } from '../../hooks/queue/use-analysis-state'
import type { Sticker } from '../../types/api'
import type { FilterContext } from '../../utils/library/sticker-filter'
import { catalogCode } from '../../utils/sticker/catalog-code'
import { StickerTile } from '../sticker/sticker-tile'
import type { Status } from '../ui/status-mark'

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
// by as much and its slots line up with the heading above. Far from view, each tile is an empty
// slot of the same size, so a large library mounts only the tiles near the scroll position and
// scrolling never shifts the layout. The selected sticker's tile is always mounted, so a deep
// link and the inspector's focus return can reach it.
export const StickerGrid = memo(function StickerGrid({
  stickers,
  labelledBy,
  analysis,
  analyses,
  selectedId,
  onSelect,
}: Props) {
  const selected = selectedId !== undefined && stickers.some((sticker) => sticker.id === selectedId)
  const [attach, mounted] = useNearScrollArea(selected)
  return (
    <ul ref={attach} aria-labelledby={labelledBy} className="-mx-1 grid grid-cols-tiles gap-2">
      {stickers.map((sticker) => (
        <li
          key={sticker.id}
          data-sticker-slot={sticker.id}
          aria-hidden={!mounted}
          className="flex aspect-square"
        >
          {mounted && (
            <LibraryTile
              sticker={sticker}
              status={analysis.statusOf(sticker)}
              lettering={analyses.get(sticker.id)?.text}
              selected={sticker.id === selectedId}
              onSelect={onSelect}
            />
          )}
        </li>
      ))}
    </ul>
  )
})

// Every prop is a value or keeps its identity while the sticker is unchanged, so a progress
// update or a new selection renders only the tiles it affects.
const LibraryTile = memo(function LibraryTile({
  sticker,
  status,
  lettering,
  selected,
  onSelect,
}: {
  sticker: Sticker
  status: Status
  lettering: string | undefined
  selected: boolean
  onSelect: (id: string) => void
}) {
  return (
    <StickerTile
      art={sticker}
      id={sticker.id}
      status={status}
      lettering={lettering}
      label={[catalogCode(sticker.digest), lettering].filter(Boolean).join(' ')}
      selected={selected}
      onSelect={() => onSelect(sticker.id)}
    />
  )
})
