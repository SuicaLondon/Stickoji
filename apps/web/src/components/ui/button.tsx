import { LoaderCircle } from 'lucide-react'
import type { ComponentPropsWithRef, ReactNode } from 'react'
import { buttonStyle, type ButtonLook } from '../../utils/shared/button-style'

type Props = ComponentPropsWithRef<'button'> &
  ButtonLook & {
    busy?: boolean
    // Replaces the label while busy, such as "Saving…" for "Save".
    busyLabel?: ReactNode
    // Cannot act for now. Say why beside it or in its title.
    unavailable?: boolean
  }

function label(busy: boolean, busyLabel: ReactNode, children: ReactNode) {
  if (busy && busyLabel !== undefined) return busyLabel
  return children
}

// A busy or unavailable button keeps keyboard focus: it is marked disabled for assistive
// technology and ignores activation, where a disabled attribute would drop focus to the page.
export function Button({
  variant,
  size,
  busy = false,
  busyLabel,
  unavailable = false,
  disabled,
  className,
  children,
  type = 'button',
  onClick,
  ...rest
}: Props) {
  const inactive = busy || unavailable
  return (
    <button
      type={type}
      disabled={disabled}
      aria-disabled={inactive || undefined}
      aria-busy={busy || undefined}
      onClick={(event) => {
        if (!inactive) return onClick?.(event)
        event.preventDefault()
        // Enter in a field presses its form's button, which may wait out of sight.
        if (unavailable) event.currentTarget.scrollIntoView({ block: 'nearest' })
      }}
      className={buttonStyle({ variant, size, className })}
      {...rest}
    >
      {busy && (
        <LoaderCircle aria-hidden className="size-3.5 animate-spin motion-reduce:animate-none" />
      )}
      {label(busy, busyLabel, children)}
    </button>
  )
}
