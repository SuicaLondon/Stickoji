import {
  CircleCheck,
  CircleMinus,
  Clock3,
  LoaderCircle,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '../../utils/shared/cn'

export type StepState = 'waiting' | 'active' | 'done' | 'skipped' | 'attention'

// Each state has its own mark shape, as status marks do. The description says the state in words.
const marks: Record<StepState, { icon: LucideIcon; tone: string; spin?: boolean }> = {
  waiting: { icon: Clock3, tone: 'text-faint' },
  active: { icon: LoaderCircle, tone: 'text-info', spin: true },
  done: { icon: CircleCheck, tone: 'text-ok' },
  skipped: { icon: CircleMinus, tone: 'text-faint' },
  attention: { icon: TriangleAlert, tone: 'text-warn' },
}

// One stage of a longer task: its mark, its name and what it is doing now. A progress bar or a
// list of the stage's work goes underneath; `aside` sits beside the name.
export function ProgressStep({
  state,
  title,
  description,
  aside,
  children,
}: {
  state: StepState
  title: string
  description: string
  aside?: ReactNode
  children?: ReactNode
}) {
  const { icon: Icon, tone, spin } = marks[state]
  return (
    <li className="flex gap-3">
      <Icon
        aria-hidden
        className={cn(
          'mt-0.5 size-4 shrink-0',
          tone,
          spin && 'animate-spin motion-reduce:animate-none',
        )}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <p className="text-small font-bold text-ink">{title}</p>
          {aside}
        </div>
        <p className="text-small text-muted">{description}</p>
        {children}
      </div>
    </li>
  )
}
