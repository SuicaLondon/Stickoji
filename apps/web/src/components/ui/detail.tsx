import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '../../utils/shared/cn'

// A read-only fact: a small caption over its value. An icon in the caption tells apart facts
// that look alike.
export function Detail({
  label,
  icon: Icon,
  children,
}: {
  label: string
  icon?: LucideIcon
  children: ReactNode
}) {
  return (
    <div>
      <p className={cn('text-label text-muted', Icon && 'flex items-center gap-1')}>
        {Icon && <Icon aria-hidden className="size-3.5 shrink-0" />}
        {label}
      </p>
      {children}
    </div>
  )
}
