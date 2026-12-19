import { NotebookPen } from 'lucide-react'
import { useRef, useState } from 'react'
import { useI18n } from '../../hooks/app/use-i18n'
import { Button } from '../ui/button'
import { CloseButton } from '../ui/close-button'
import { ContextForm } from './context-form'

// Keep the editor available even when no collection follows a sticker set yet.
export function ContextEditor({ collectionId }: { collectionId?: string }) {
  const { messages } = useI18n()
  const dialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button
        aria-haspopup="dialog"
        onClick={() => {
          setOpen(true)
          dialog.current?.showModal()
        }}
      >
        <NotebookPen aria-hidden className="size-4" />
        {messages.context.title}
      </Button>
      <dialog
        ref={dialog}
        onClose={() => setOpen(false)}
        aria-labelledby="context-title"
        className="m-auto w-full max-w-lg rounded-panel bg-paper p-5 text-ink shadow-float backdrop:bg-ink/30"
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 id="context-title" className="font-display text-heading">
            {messages.context.title}
          </h2>
          <CloseButton onClick={() => dialog.current?.close()} />
        </div>
        {open && <ContextForm collectionId={collectionId} />}
      </dialog>
    </>
  )
}
