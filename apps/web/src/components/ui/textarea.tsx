import type { ComponentProps } from 'react'
import { cn } from '../../utils/shared/cn'

// A multi-line field with the same faint border and radius as a text input.
export function Textarea({ className, rows = 3, ...rest }: ComponentProps<'textarea'>) {
  return (
    <textarea
      rows={rows}
      className={cn(
        'w-full resize-y rounded-control border border-faint bg-paper px-3 py-2 text-body text-ink',
        className,
      )}
      {...rest}
    />
  )
}
