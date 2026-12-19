import type { ReactNode } from 'react'

// The page title in the album's display face, with the page's filters and primary action. The row
// keeps its height without controls, so the title sits in the same place on every page.
export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex min-h-20 flex-wrap items-center gap-3 px-5 pt-6 pb-4 lg:px-8">
      <h1 className="mr-auto font-display text-display text-balance">{title}</h1>
      {children}
    </div>
  )
}
