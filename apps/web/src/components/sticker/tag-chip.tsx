import { PenLine, Sparkles, X, type LucideIcon } from 'lucide-react'
import { cn } from '../../utils/shared/cn'

// Manual tags are cover-tinted with a pen mark; AI tags are outlined with a spark mark.
const kinds: Record<'manual' | 'ai', { icon: LucideIcon; tone: string }> = {
  manual: { icon: PenLine, tone: 'border-cover bg-cover-soft text-cover-deep' },
  ai: { icon: Sparkles, tone: 'border-line-strong bg-paper text-muted' },
}

export function TagChip({
  tag,
  kind = 'ai',
  onRemove,
  removeLabel,
}: {
  tag: string
  kind?: keyof typeof kinds
  onRemove?: () => void
  removeLabel?: string
}) {
  const { icon: Icon, tone } = kinds[kind]
  return (
    <span
      className={cn(
        'inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-small font-semibold',
        tone,
      )}
    >
      <Icon aria-hidden className="size-3 shrink-0 opacity-70" />
      <span>{tag}</span>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={removeLabel}
          className="-mr-0.5 rounded-full p-0.5 hover:bg-paper/20"
        >
          <X aria-hidden className="size-3" />
        </button>
      )}
    </span>
  )
}
