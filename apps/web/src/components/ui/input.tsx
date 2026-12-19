import type { ComponentProps } from 'react'
import { cn } from '../../utils/shared/cn'

const sizes = {
  sm: 'h-9 px-2.5 text-small',
  md: 'h-10 px-3 text-body',
}

type Props = Omit<ComponentProps<'input'>, 'size'> & { size?: keyof typeof sizes }

// A text or number field. The faint border keeps 3:1 contrast against the page.
export function Input({ size = 'md', className, ...rest }: Props) {
  return (
    <input
      className={cn(
        'min-w-0 rounded-control border border-faint bg-paper text-ink',
        sizes[size],
        className,
      )}
      {...rest}
    />
  )
}
