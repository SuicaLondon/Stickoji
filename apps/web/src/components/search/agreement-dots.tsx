import type { SearchMode } from '../../types/api'
import { searchModes } from '../../utils/search/search-run'
import { cn } from '../../utils/shared/cn'
import { modeInk } from './mode-chip'

function ink(mode: SearchMode, found: SearchMode[]) {
  if (found.includes(mode)) return modeInk[mode].swatch
  return 'border border-line-strong'
}

// One dot per mode, always in lane order, filled where that mode found the sticker. Position
// carries the meaning as well as color. The row says the same in words for assistive technology.
export function AgreementDots({ found }: { found: SearchMode[] }) {
  return (
    <span aria-hidden className="flex items-center gap-0.5">
      {searchModes.map((mode) => (
        <span key={mode} className={cn('size-2 rounded-full', ink(mode, found))} />
      ))}
    </span>
  )
}
