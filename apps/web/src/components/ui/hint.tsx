import type { ReactNode } from 'react'
import { cn } from '../../utils/shared/cn'

const tones = {
  muted: 'text-muted',
  faint: 'text-faint',
  warn: 'text-warn',
}

const sizes = {
  small: 'text-small',
  data: 'text-data',
}

// One line of secondary text: an explanation, an empty list, or a gentle warning. Give it an ID
// when a field points at it with aria-describedby.
export function Hint({
  id,
  tone = 'muted',
  size = 'small',
  className,
  children,
}: {
  id?: string
  tone?: keyof typeof tones
  size?: keyof typeof sizes
  className?: string
  children: ReactNode
}) {
  return (
    <p id={id} className={cn(tones[tone], sizes[size], className)}>
      {children}
    </p>
  )
}
