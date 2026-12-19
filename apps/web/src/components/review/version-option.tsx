import { useId, type ReactNode } from 'react'
import { cn } from '../../utils/shared/cn'

// One version of a field as a choice. The whole box selects it, and the chosen box takes the
// cover tint. The value describes the radio, so a screen reader hears what it would choose.
// Aligned, its rows of keywords share the rows of the version beside it.
export function VersionOption({
  name,
  label,
  checked,
  onSelect,
  aligned = false,
  children,
}: {
  name: string
  label: string
  checked: boolean
  onSelect: () => void
  aligned?: boolean
  children: ReactNode
}) {
  const valueId = useId()
  return (
    <div
      className={cn(
        'relative flex min-w-0 flex-col gap-1.5 rounded-control border border-line-strong bg-paper px-3 py-2.5 transition-colors duration-150 hover:border-cover/60 has-checked:border-cover has-checked:bg-cover-soft',
        aligned && 'md:row-span-5 md:grid md:grid-rows-subgrid',
      )}
    >
      <label className="flex cursor-pointer items-center gap-2 text-data font-bold text-muted after:absolute after:inset-0 after:rounded-control">
        <input
          type="radio"
          name={name}
          checked={checked}
          onChange={onSelect}
          aria-describedby={valueId}
          className="size-4 shrink-0"
        />
        {label}
      </label>
      <div id={valueId} className={cn(aligned && 'md:row-span-4 md:grid md:grid-rows-subgrid')}>
        {children}
      </div>
    </div>
  )
}
