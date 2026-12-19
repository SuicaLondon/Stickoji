import type { ComponentProps } from 'react'
import { cn } from '../../utils/shared/cn'

type Props = Omit<ComponentProps<'select'>, 'onChange' | 'className'> & {
  label: string
  onValueChange: (value: string) => void
  className?: string
}

// A native choice list in a toolbar. Its first option names what it filters, so the label stays
// available to screen readers only.
export function Select({ label, onValueChange, className, children, ...rest }: Props) {
  return (
    <label className={cn('flex min-w-0', className)}>
      <span className="sr-only">{label}</span>
      <select
        onChange={(event) => onValueChange(event.target.value)}
        className="h-10 w-full min-w-0 rounded-control border border-faint bg-paper px-2 text-body text-ink"
        {...rest}
      >
        {children}
      </select>
    </label>
  )
}
