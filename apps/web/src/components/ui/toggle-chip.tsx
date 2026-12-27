import { LoaderCircle } from 'lucide-react'
import type { ReactNode } from 'react'

// A pill that toggles a filter or a selection. Its pressed state alone drives the style. Like a
// busy Button, a busy or disabled chip keeps focus and ignores activation.
export function ToggleChip({
  pressed,
  onClick,
  count,
  busy = false,
  disabled = false,
  label,
  children,
}: {
  pressed: boolean
  onClick: () => void
  count?: number
  busy?: boolean
  disabled?: boolean
  // A fuller name when the visible text alone is ambiguous.
  label?: string
  children: ReactNode
}) {
  const blocked = busy || disabled
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={label}
      aria-disabled={blocked || undefined}
      aria-busy={busy || undefined}
      onClick={() => {
        if (!blocked) onClick()
      }}
      className="flex h-8 items-center gap-1.5 rounded-full border border-line-strong bg-paper px-3 text-small font-bold text-ink transition-colors duration-150 not-aria-pressed:hover:bg-sunken in-aria-disabled:cursor-not-allowed in-aria-disabled:opacity-60 aria-disabled:cursor-not-allowed aria-disabled:opacity-60 aria-pressed:border-cover aria-pressed:bg-cover-soft aria-pressed:text-cover-deep"
    >
      {busy && (
        <LoaderCircle aria-hidden className="size-3.5 animate-spin motion-reduce:animate-none" />
      )}
      {children}
      {count !== undefined && <span className="text-data opacity-75">{count}</span>}
    </button>
  )
}
