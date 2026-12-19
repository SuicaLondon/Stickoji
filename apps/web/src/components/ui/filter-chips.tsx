import { ToggleChip } from './toggle-chip'

export type FilterOption<T extends string> = { id: T; label: string; count?: number }

// A single-choice row of pills. A filter's pills show how many items each would leave.
export function FilterChips<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: FilterOption<T>[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((option) => (
        <ToggleChip
          key={option.id}
          pressed={option.id === value}
          count={option.count}
          onClick={() => onChange(option.id)}
        >
          {option.label}
        </ToggleChip>
      ))}
    </div>
  )
}
