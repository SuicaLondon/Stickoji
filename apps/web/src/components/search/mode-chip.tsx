import { useI18n } from '../../hooks/app/use-i18n'
import type { SearchMode } from '../../types/api'
import { cn } from '../../utils/shared/cn'

// The four sticker colors belong to the four search modes and nothing else. The agent's
// character tool is not a search mode, so it keeps the plain ink.
type ChipMode = SearchMode | 'character'
export const modeInk: Record<ChipMode, { swatch: string; text: string }> = {
  text: { swatch: 'bg-teal', text: 'text-teal-ink' },
  description: { swatch: 'bg-berry', text: 'text-berry-ink' },
  vector: { swatch: 'bg-sun', text: 'text-sun-ink' },
  character: { swatch: 'bg-ink', text: 'text-ink' },
  agent: { swatch: 'bg-grape', text: 'text-grape-ink' },
}

export function ModeChip({ mode, className }: { mode: ChipMode; className?: string }) {
  const { messages } = useI18n()
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 text-small font-bold',
        modeInk[mode].text,
        className,
      )}
    >
      <span aria-hidden className={cn('size-2.5 rounded-full', modeInk[mode].swatch)} />
      {messages.search.modes[mode]}
    </span>
  )
}
