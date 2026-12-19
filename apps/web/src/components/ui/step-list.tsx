import type { ReactNode } from 'react'
import { cn } from '../../utils/shared/cn'

// The stages of a longer task in order, grouped in a canvas well inside their panel.
export function StepList({
  label,
  className,
  children,
}: {
  label: string
  className?: string
  children: ReactNode
}) {
  return (
    <ol
      aria-label={label}
      className={cn('flex w-full flex-col gap-4 rounded-control bg-canvas px-4 py-3', className)}
    >
      {children}
    </ol>
  )
}
