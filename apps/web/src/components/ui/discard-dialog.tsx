import { useEscape } from '../../hooks/app/use-escape'
import { useI18n } from '../../hooks/app/use-i18n'
import { ConfirmDialog } from './confirm-dialog'

// Asks before unsaved edits are thrown away.
export function DiscardDialog({
  open,
  onStay,
  onDiscard,
}: {
  open: boolean
  onStay: () => void
  onDiscard: () => void
}) {
  const { messages } = useI18n()
  const m = messages.unsaved
  useEscape(open, onStay)
  return (
    <ConfirmDialog
      open={open}
      title={m.title}
      confirmLabel={messages.characters.discard}
      dismissLabel={m.stay}
      tone="danger"
      // Clicking its text would move the selection, and typing would not resume in the field that
      // focus returns to.
      className="select-none"
      onConfirm={onDiscard}
      onClose={onStay}
    >
      {m.body}
    </ConfirmDialog>
  )
}
