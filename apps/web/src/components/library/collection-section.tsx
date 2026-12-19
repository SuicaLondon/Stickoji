import { useId, type ReactNode } from 'react'
import { cn } from '../../utils/shared/cn'
import { GroupHeader } from '../ui/group-header'
import { Hint } from '../ui/hint'
import { Panel } from '../ui/panel'

// The first level of the library: an album page per collection, its sticker sets ruled off
// beneath the title. A loose page has a dashed edge, for stickers not bound into any collection.
export function CollectionSection({
  title,
  photo,
  facts,
  hint,
  actions,
  loose = false,
  children,
}: {
  title: string
  photo?: ReactNode
  facts: ReactNode
  hint?: string
  actions?: ReactNode
  loose?: boolean
  children: ReactNode
}) {
  const id = useId()
  return (
    <Panel
      as="section"
      aria-labelledby={id}
      className={cn(
        'flex flex-col gap-4 px-4 pt-4 pb-1 sm:px-5 sm:pt-5',
        loose && 'border-2 border-dashed border-line-strong shadow-none',
      )}
    >
      <GroupHeader
        photo={photo}
        title={
          <h2 id={id} className="font-display text-heading text-balance break-words">
            {title}
          </h2>
        }
        facts={facts}
      >
        {actions}
      </GroupHeader>
      {hint && <Hint>{hint}</Hint>}
      <div className="flex flex-col divide-y divide-line border-t border-line">{children}</div>
    </Panel>
  )
}
