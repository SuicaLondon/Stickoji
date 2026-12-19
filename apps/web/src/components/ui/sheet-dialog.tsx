import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '../../utils/shared/cn'
import { CloseButton } from './close-button'

const widths = {
  md: 'max-w-2xl',
  lg: 'max-w-3xl',
  // The widest switches between views of different lengths, so it keeps the viewport's height
  // and switching never moves it.
  xl: 'max-w-5xl md:h-full',
}

// A native modal for a task over many stickers, rendered at the end of the body so it never sits
// inside the page that opened it. It opens when it mounts, and Escape, the close button and the
// footer's own buttons all close it the same way. On a phone it takes the whole screen; elsewhere
// it grows with its content up to the viewport, and only the middle scrolls.
export function SheetDialog({
  title,
  status,
  width = 'lg',
  children,
  footer,
  onClose,
}: {
  title: string
  // A live line under the title, such as how many stickers it holds.
  status?: ReactNode
  width?: keyof typeof widths
  children: ReactNode
  footer: (close: () => void) => ReactNode
  onClose: () => void
}) {
  const titleId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  // Closing goes through the native dialog, which returns focus to the control that opened it.
  const [closing, setClosing] = useState(false)
  useEffect(() => {
    const node = dialog.current
    if (!node) return
    if (closing) node.close()
    else if (!node.open) node.showModal()
  }, [closing])
  const close = () => setClosing(true)
  return createPortal(
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby={titleId}
      className={cn(
        'm-auto w-full flex-col rounded-panel bg-paper p-0 text-ink shadow-float backdrop:bg-ink/30 open:flex max-md:h-dvh max-md:max-h-none max-md:rounded-none',
        widths[width],
      )}
    >
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-5 py-4">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 id={titleId} className="font-display text-heading text-balance break-words">
            {title}
          </h2>
          {status && (
            <p role="status" className="text-small text-muted">
              {status}
            </p>
          )}
        </div>
        <CloseButton onClick={close} />
      </div>
      <div className="relative flex min-h-0 flex-auto flex-col gap-3 overflow-y-auto px-5 py-4">
        {children}
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line px-5 py-3">
        {footer(close)}
      </div>
    </dialog>,
    document.body,
  )
}
