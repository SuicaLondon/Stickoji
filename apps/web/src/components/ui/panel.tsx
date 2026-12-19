import type { ComponentPropsWithoutRef, ElementType } from 'react'
import { cn } from '../../utils/shared/cn'

type Props<T extends ElementType> = { as?: T; className?: string } & Omit<
  ComponentPropsWithoutRef<T>,
  'as' | 'className'
>

// A white album page on the cream ground. `as` keeps the right landmark or form semantics.
export function Panel<T extends ElementType = 'div'>({ as, className, ...rest }: Props<T>) {
  const Element: ElementType = as ?? 'div'
  return <Element className={cn('rounded-panel bg-paper shadow-page', className)} {...rest} />
}
