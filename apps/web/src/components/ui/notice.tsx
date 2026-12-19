import { CircleAlert, CircleCheck, Info, TriangleAlert, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '../../utils/shared/cn'

type Tone = 'info' | 'ok' | 'warn' | 'danger'

// Failures interrupt as alerts; everything else is announced politely as a status.
const tones: Record<Tone, { icon: LucideIcon; box: string; role: 'alert' | 'status' }> = {
  info: { icon: Info, box: 'border-info/25 bg-info-soft text-info', role: 'status' },
  ok: { icon: CircleCheck, box: 'border-ok/25 bg-ok-soft text-ok', role: 'status' },
  warn: { icon: TriangleAlert, box: 'border-warn/30 bg-warn-soft text-warn', role: 'status' },
  danger: { icon: CircleAlert, box: 'border-danger/25 bg-danger-soft text-danger', role: 'alert' },
}

// The icon stays with the first line of the message, and an action centers on the whole of it.
export function Notice({
  tone = 'info',
  children,
  action,
  className,
}: {
  tone?: Tone
  children: ReactNode
  action?: ReactNode
  className?: string
}) {
  const { icon: Icon, box, role } = tones[tone]
  return (
    <div
      role={role}
      className={cn(
        'flex items-center gap-3 rounded-control border px-3 py-2 text-small',
        box,
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-2">
        <span className="flex h-lh items-center">
          <Icon aria-hidden className="size-4 shrink-0" />
        </span>
        <div className="min-w-0 flex-1 text-ink">{children}</div>
      </div>
      {action}
    </div>
  )
}
