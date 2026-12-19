import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useI18n } from '../../hooks/app/use-i18n'
import type { Collection } from '../../types/api'
import { Button } from '../ui/button'
import { StickerPicker } from './sticker-picker'

// Opens the sticker picker for the collection, its page's main action. The picker exists only
// while it is open, and closing it returns focus to this button.
export function AddStickers({ collection }: { collection: Collection }) {
  const { messages } = useI18n()
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="primary" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <Plus aria-hidden className="size-4" />
        {messages.collections.addStickers}
      </Button>
      {open && <StickerPicker collection={collection} onClose={() => setOpen(false)} />}
    </>
  )
}
