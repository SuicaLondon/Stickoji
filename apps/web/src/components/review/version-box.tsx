import type { ReactNode } from 'react'
import { cn } from '../../utils/shared/cn'

// One version of a field, read-only, in a canvas well beside the other. Aligned, its rows of
// keywords share the rows of the version beside it.
export function VersionBox({
  label,
  aligned = false,
  children,
}: {
  label: string
  aligned?: boolean
  children: ReactNode
}) {
  return (
    <div
      className={cn(
        'flex min-w-0 flex-col gap-1.5 rounded-control bg-canvas px-3 py-2.5',
        aligned && 'md:row-span-5 md:grid md:grid-rows-subgrid',
      )}
    >
      <p className="text-data font-bold text-muted">{label}</p>
      {children}
    </div>
  )
}
