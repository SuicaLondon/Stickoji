import type { ReactNode } from 'react'
import { cn } from '../../utils/shared/cn'

// One term and value of the analysis fact list. Analysis output is always English.
export function AnalysisFact({
  term,
  className,
  children,
}: {
  term: string
  className?: string
  children: ReactNode
}) {
  return (
    <>
      <dt className="text-muted">{term}</dt>
      <dd className={cn('col-span-2', className)} lang="en">
        {children}
      </dd>
    </>
  )
}
