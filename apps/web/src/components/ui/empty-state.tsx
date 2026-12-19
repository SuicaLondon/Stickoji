import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

export function EmptyState({
  icon: Icon,
  art,
  title,
  children,
}: {
  title: string
  children?: ReactNode
} & ({ icon: LucideIcon; art?: never } | { art: 'album' | 'search'; icon?: never })) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-panel bg-paper px-6 py-12 text-center shadow-page">
      {art && (
        <img
          src={`/art/${art}.webp`}
          alt=""
          draggable={false}
          className="mb-2 h-28 w-auto sticker-float sm:h-32"
        />
      )}
      {Icon && (
        <span className="mb-2 flex size-16 -rotate-3 items-center justify-center rounded-slot border-2 border-dashed border-line-strong slot">
          <Icon aria-hidden className="size-6 text-faint" />
        </span>
      )}
      <p className="font-display text-heading">{title}</p>
      {children && <div className="max-w-md text-small text-muted">{children}</div>}
    </div>
  )
}
