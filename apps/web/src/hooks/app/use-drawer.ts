import { useEffect, useRef } from 'react'
import { drawerQuery, useMediaQuery } from './use-media-query'

// Below the xl breakpoint a side panel becomes a modal drawer. It takes focus when it opens or
// shows a new item, and Escape closes it unless a dialog on top handles Escape itself.
export function useDrawer<T extends HTMLElement>(itemKey: string, onClose: () => void) {
  const drawer = useMediaQuery(drawerQuery)
  const panel = useRef<T>(null)
  useEffect(() => {
    if (!drawer) return
    panel.current?.focus()
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && document.querySelector('dialog[open]') === null) onClose()
    }
    document.addEventListener('keydown', close)
    return () => document.removeEventListener('keydown', close)
  }, [drawer, itemKey, onClose])
  return panel
}
