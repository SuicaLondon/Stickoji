import { useEffect, useId, useRef, type ReactNode } from 'react'
import { useI18n } from '../../hooks/app/use-i18n'
import { cn } from '../../utils/shared/cn'
import { Button } from './button'

// A native dialog for paid or irreversible actions only: it traps focus, closes on Escape and
// returns focus to the control that opened it. Without anything to confirm it only explains why.
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  dismissLabel,
  tone = 'primary',
  busy,
  unavailable,
  holdOpen = false,
  className,
  onConfirm,
  onClose,
}: {
  open: boolean
  title: string
  children: ReactNode
  confirmLabel: string
  // Replaces Cancel where it would be unclear what stays.
  dismissLabel?: string
  // Danger is for an action that cannot be undone, such as a deletion.
  tone?: 'primary' | 'danger'
  busy?: boolean
  // The action waits for something, such as a choice in the dialog.
  unavailable?: boolean
  // A paid request is in flight, so Cancel and Escape wait for its answer.
  holdOpen?: boolean
  className?: string
  onConfirm?: () => void
  onClose: () => void
}) {
  const { messages } = useI18n()
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const node = dialog.current
    if (!node) return
    if (open && !node.open) node.showModal()
    if (!open && node.open) node.close()
  }, [open])
  let dismiss = messages.common.close
  if (onConfirm) dismiss = messages.common.cancel
  return (
    <dialog
      ref={dialog}
      onClose={(event) => {
        // The event arrives a moment late, when the dialog may already be open again.
        if (!event.currentTarget.open) onClose()
      }}
      onCancel={(event) => {
        if (holdOpen) event.preventDefault()
      }}
      aria-labelledby={titleId}
      className={cn(
        // Forced colors drop the shadow and draw the outline, so the dialog keeps an edge.
        'm-auto w-full max-w-md rounded-panel bg-paper p-0 text-ink shadow-float outline outline-transparent backdrop:bg-ink/30',
        className,
      )}
    >
      <div className="flex flex-col gap-3 p-5">
        <h2 id={titleId} className="font-display text-heading text-balance break-words">
          {title}
        </h2>
        <div className="flex flex-col gap-2 text-small text-pretty text-muted">{children}</div>
        <div className="mt-2 flex flex-wrap justify-end gap-2">
          <Button unavailable={holdOpen} onClick={() => dialog.current?.close()}>
            {dismissLabel ?? dismiss}
          </Button>
          {onConfirm && (
            <Button variant={tone} busy={busy} unavailable={unavailable} onClick={onConfirm}>
              {confirmLabel}
            </Button>
          )}
        </div>
      </div>
    </dialog>
  )
}
