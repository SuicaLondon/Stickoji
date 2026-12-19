import type { ReactNode } from 'react'
import { useI18n } from '../../hooks/app/use-i18n'
import type { Sticker } from '../../types/api'
import { cn } from '../../utils/shared/cn'
import { catalogCode } from '../../utils/sticker/catalog-code'
import { StickerArt } from '../sticker/sticker-art'
import { StatusMark, type Status } from '../ui/status-mark'

// A sticker of a collection, laid out like a library tile: the artwork in its slot, then its
// catalog code and analysis state on the label strip. `corner` sits on the slot's top right, and
// `mark` replaces the analysis state where another fact matters more. An excluded sticker says so
// on its slot, and only its artwork fades, so text keeps its contrast.
export function MemberSlot({
  sticker,
  excluded,
  excludedLabel,
  status,
  mark,
  corner,
}: {
  sticker: Sticker
  excluded: boolean
  excludedLabel?: string
  status?: Status
  mark?: ReactNode
  corner?: ReactNode
}) {
  const { messages } = useI18n()
  return (
    <span className="flex w-full flex-col">
      <span className="relative flex aspect-square min-h-0 items-center justify-center rounded-control slot p-2.5">
        <span
          className={cn(
            'flex size-full min-h-0 items-center justify-center transition-opacity duration-150',
            excluded && 'opacity-35 grayscale',
          )}
        >
          <span className="flex size-full min-h-0 sticker-float items-center justify-center">
            <StickerArt art={sticker} label="" />
          </span>
        </span>
        {corner && <span className="absolute top-1 right-1 flex">{corner}</span>}
        {excluded && (
          <span className="absolute inset-x-1 bottom-1.5 flex justify-center">
            <span className="truncate rounded-full bg-paper px-2 py-0.5 text-label text-muted">
              {excludedLabel ?? messages.collections.excludedMark}
            </span>
          </span>
        )}
      </span>
      <span className="flex h-7 items-center justify-between gap-1 px-1">
        <span className="font-mono text-data text-muted">{catalogCode(sticker.digest)}</span>
        {status && <StatusMark status={status} iconOnly />}
        {mark}
      </span>
    </span>
  )
}
