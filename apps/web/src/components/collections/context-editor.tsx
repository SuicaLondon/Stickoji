import { NotebookPen } from 'lucide-react'
import { useState } from 'react'
import { useI18n } from '../../hooks/app/use-i18n'
import { useModal } from '../../hooks/app/use-modal'
import { useContextForm } from '../../hooks/collections/use-context-form'
import { Button } from '../ui/button'
import { CloseButton } from '../ui/close-button'
import { DiscardDialog } from '../ui/discard-dialog'
import { ContextForm } from './context-form'

// Keep the editor available even when no collection follows a sticker set yet.
export function ContextEditor({ collectionId }: { collectionId?: string }) {
  const { messages } = useI18n()
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <NotebookPen aria-hidden className="size-4" />
        {messages.context.title}
      </Button>
      {open && <ContextDialog collectionId={collectionId} onClose={() => setOpen(false)} />}
    </>
  )
}

function ContextDialog({ collectionId, onClose }: { collectionId?: string; onClose: () => void }) {
  const { messages } = useI18n()
  const form = useContextForm(collectionId)
  const { dialog, close, onCancel, question } = useModal(form.dirty)
  return (
    <>
      <dialog
        ref={dialog}
        onClose={onClose}
        onCancel={onCancel}
        aria-labelledby="context-title"
        className="m-auto w-full max-w-lg rounded-panel bg-paper p-5 text-ink shadow-float backdrop:bg-ink/30"
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 id="context-title" className="font-display text-heading">
            {messages.context.title}
          </h2>
          <CloseButton onClick={close} />
        </div>
        <ContextForm form={form} />
      </dialog>
      <DiscardDialog {...question} />
    </>
  )
}
