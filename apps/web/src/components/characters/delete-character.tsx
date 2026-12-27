import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useErrorMessage } from '../../hooks/app/use-error-message'
import { useI18n } from '../../hooks/app/use-i18n'
import { routeHref } from '../../hooks/app/use-route'
import { useLeaveFor } from '../../hooks/app/use-unsaved'
import { useDeleteCharacter } from '../../hooks/characters/use-characters'
import type { Character } from '../../types/api'
import { Button } from '../ui/button'
import { ConfirmDialog } from '../ui/confirm-dialog'
import { Notice } from '../ui/notice'

// Deleting a profile cannot be undone, so it asks first and says what stays: the stickers, their
// analysis history and their collections.
export function DeleteCharacter({
  character,
  onAccepted,
}: {
  character: Character
  onAccepted: () => void
}) {
  const { messages, t } = useI18n()
  const errorMessage = useErrorMessage()
  const m = messages.characters.delete
  const [open, setOpen] = useState(false)
  const remove = useDeleteCharacter(onAccepted)
  const leaveFor = useLeaveFor()
  return (
    <>
      <Button variant="danger" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <Trash2 aria-hidden className="size-4" />
        {m.action}
      </Button>
      <ConfirmDialog
        open={open}
        tone="danger"
        title={t(m.title, { name: character.name })}
        confirmLabel={m.confirm}
        busy={remove.isPending}
        onConfirm={() =>
          remove.mutate(character.id, { onSuccess: () => leaveFor(routeHref('characters')) })
        }
        onClose={() => {
          remove.reset()
          setOpen(false)
        }}
      >
        <p>{m.body}</p>
        {remove.error && <Notice tone="danger">{errorMessage(remove.error)}</Notice>}
      </ConfirmDialog>
    </>
  )
}
