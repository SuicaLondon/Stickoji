import { Search } from 'lucide-react'
import type { ComponentProps } from 'react'
import { cn } from '../../utils/shared/cn'

const sizes = {
  md: 'text-body',
  lg: 'text-title font-normal',
}

type Props = Omit<ComponentProps<'input'>, 'onChange' | 'className' | 'size'> & {
  label: string
  onValueChange: (value: string) => void
  size?: keyof typeof sizes
  className?: string
}

// A rounded search input with a leading icon. The label stays available to screen readers.
export function SearchField({
  label,
  onValueChange,
  size = 'md',
  className,
  placeholder = label,
  ...rest
}: Props) {
  return (
    <label className={cn('relative', className)}>
      <span className="sr-only">{label}</span>
      <Search
        aria-hidden
        className="pointer-events-none absolute top-3 left-3.5 size-4 text-faint"
      />
      <input
        placeholder={placeholder}
        onChange={(event) => onValueChange(event.target.value)}
        className={cn(
          'h-10 w-full rounded-full border border-faint bg-paper pr-3 pl-10',
          sizes[size],
        )}
        {...rest}
      />
    </label>
  )
}
