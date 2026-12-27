import { useContext, useEffect, useRef, useState, type SyntheticEvent } from 'react'
import { useEscape } from './use-escape'
import { PageAsks, useUnsaved } from './use-unsaved'

// A native modal that opens when it mounts and closes through the native dialog, which returns
// focus to the control that opened it. With unsaved edits, every way of closing it asks first.
export function useModal(unsaved = false) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [closing, setClosing] = useState(false)
  const [asked, setAsked] = useState(false)
  useUnsaved(unsaved && !closing)
  // Once the edits are saved there is nothing left to ask. The page's question takes the place of
  // this one and answers Escape itself.
  const pageAsks = useContext(PageAsks)
  if (asked && (pageAsks || !unsaved)) setAsked(false)
  useEffect(() => {
    const node = dialog.current
    if (!node) return
    if (closing) node.close()
    else if (!node.open) node.showModal()
  }, [closing])
  const close = () => {
    if (unsaved) setAsked(true)
    else setClosing(true)
  }
  useEscape(unsaved && !asked && !closing && !pageAsks, close)
  return {
    dialog,
    close,
    onCancel: (event: SyntheticEvent) => {
      if (!unsaved) return
      event.preventDefault()
      close()
    },
    question: {
      open: asked,
      onStay: () => setAsked(false),
      onDiscard: () => {
        setAsked(false)
        setClosing(true)
      },
    },
  }
}
