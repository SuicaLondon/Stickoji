import type { ReactNode } from 'react'

export function Section({
  title,
  children,
  action,
}: {
  title: string
  children: ReactNode
  action?: ReactNode
}) {
  return (
    <section className="flex flex-col gap-2.5 px-5 pt-4 pb-1">
      <div className="flex items-center gap-2">
        <h3 className="mr-auto font-display text-title">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  )
}
