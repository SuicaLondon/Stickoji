import { useId, type ReactNode } from 'react'

// A labeled form control. The hint is tied to the control through aria-describedby, so the
// child receives the ID to put on its input, or undefined when there is no hint.
export function Field({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: (describedBy: string | undefined) => ReactNode
}) {
  const hintId = useId()
  let describedBy: string | undefined
  if (hint) describedBy = hintId
  return (
    <label className="flex flex-col gap-1">
      <span className="text-label text-muted">{label}</span>
      {children(describedBy)}
      {hint && (
        <span id={hintId} className="text-data text-muted">
          {hint}
        </span>
      )}
    </label>
  )
}
