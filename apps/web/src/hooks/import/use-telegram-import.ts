import { useState } from 'react'
import type { TelegramPreview, TelegramReceipt } from '../../types/api'
import { useTelegramConfirm, useTelegramPreview } from './use-imports'

export type TelegramImported = { preview: TelegramPreview; receipt: TelegramReceipt }

type Previewing = ReturnType<typeof useTelegramPreview>

// A preview belongs to the trimmed link it was requested for, so it never stands in for another.
function previewFor(previewing: Previewing, link: string) {
  if (!previewing.isSuccess) return null
  if (previewing.variables.link !== link) return null
  return previewing.data
}

// Paste a share link, preview the set, then confirm that preview. Changing the link discards
// its preview, a pending preview and any error, so only the link on screen can be imported. A
// failed confirmation keeps the preview while the link stays the same, so it can be confirmed
// again. Nothing new starts while a request is pending, and the link holds still while the set
// is imported.
export function useTelegramImport() {
  const previewing = useTelegramPreview()
  const confirming = useTelegramConfirm()
  const [link, setLinkText] = useState('')
  const [imported, setImported] = useState<TelegramImported | null>(null)
  const current = link.trim()
  const preview = previewFor(previewing, current)
  const busy = previewing.isPending || confirming.isPending
  const blank = current === ''

  // Spaces around the link change nothing. Resetting detaches a pending preview, so its answer
  // is never shown.
  function setLink(value: string) {
    if (confirming.isPending) return
    setLinkText(value)
    if (value.trim() === previewing.variables?.link) return
    previewing.reset()
    confirming.reset()
  }

  function previewLink() {
    if (busy || blank) return
    confirming.reset()
    previewing.mutate({ link: current })
  }

  function confirm() {
    if (busy || preview === null) return
    confirming.mutate(
      { id: preview.id },
      { onSuccess: (receipt) => setImported({ preview, receipt }) },
    )
  }

  function reset() {
    setLinkText('')
    setImported(null)
    previewing.reset()
    confirming.reset()
  }

  return {
    link,
    setLink,
    blank,
    preview,
    imported,
    previewing,
    confirming,
    busy,
    previewLink,
    confirm,
    reset,
  }
}

export type TelegramImport = ReturnType<typeof useTelegramImport>
