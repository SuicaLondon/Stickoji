import {
  ClipboardCheck,
  CircleCheck,
  CircleDashed,
  CircleOff,
  CirclePause,
  Clock3,
  Hand,
  LoaderCircle,
  type LucideIcon,
} from 'lucide-react'
import { useI18n } from '../../hooks/app/use-i18n'
import { cn } from '../../utils/shared/cn'

export type Status =
  | 'unanalyzed'
  | 'queued'
  | 'running'
  | 'paused'
  | 'held'
  | 'review'
  | 'failed'
  | 'completed'
  | 'analyzed'

// Every state has its own mark shape so it never depends on color alone.
const marks: Record<Status, { icon: LucideIcon; tone: string; spin?: boolean }> = {
  unanalyzed: { icon: CircleDashed, tone: 'text-faint' },
  queued: { icon: Clock3, tone: 'text-info' },
  running: { icon: LoaderCircle, tone: 'text-info', spin: true },
  paused: { icon: CirclePause, tone: 'text-warn' },
  review: { icon: ClipboardCheck, tone: 'text-info' },
  held: { icon: Hand, tone: 'text-warn' },
  failed: { icon: CircleOff, tone: 'text-danger' },
  completed: { icon: CircleCheck, tone: 'text-ok' },
  analyzed: { icon: CircleCheck, tone: 'text-ok' },
}

// A state's mark with its name, or with `label` in its place, such as a count of stickers in that
// state. `iconOnly` keeps the text as the icon's accessible label. It aligns by its box, because
// the icon would otherwise set the baseline and push the text out of line with its neighbours.
export function StatusMark({
  status,
  label,
  iconOnly = false,
  className,
}: {
  status: Status
  label?: string
  iconOnly?: boolean
  className?: string
}) {
  const { messages } = useI18n()
  const { icon: Icon, tone, spin } = marks[status]
  const text = label ?? messages.status[status]
  const box = cn('inline-flex items-start gap-1 align-top text-small', tone, className)
  const icon = cn('size-3.5 shrink-0', spin && 'animate-spin motion-reduce:animate-none')
  if (iconOnly)
    return (
      <span className={box}>
        <Icon role="img" aria-label={text} className={icon} />
      </span>
    )
  // The mark centers on the first line, so it stays with its text when a long label wraps.
  return (
    <span className={box}>
      <span className="flex h-lh items-center">
        <Icon aria-hidden className={icon} />
      </span>
      <span>{text}</span>
    </span>
  )
}
