import type { ReactNode } from 'react'
import { cn } from '../../utils/shared/cn'

export type Column = { key: string; label: ReactNode; className?: string }

// Column headers for a data table. Width and alignment classes come with each column.
export function TableHead({ columns }: { columns: Column[] }) {
  return (
    <thead className="border-b border-line text-label text-muted">
      <tr>
        {columns.map((column) => (
          <th key={column.key} scope="col" className={cn('px-3 py-2', column.className)}>
            {column.label}
          </th>
        ))}
      </tr>
    </thead>
  )
}
