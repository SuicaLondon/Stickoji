import { useCallback, useLayoutEffect, useRef } from 'react'

// When the drawer closes, focus returns to the tile that opened it, which is interactive again.
// A sticker can have a tile on several collection pages, so the hook remembers the exact tile.
export function useTileFocusReturn(selectedId: string | null, drawer: boolean) {
  const opened = useRef<string | null>(null)
  const origin = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    const previous = opened.current
    opened.current = selectedId
    if (!drawer || previous === null || selectedId !== null) return
    const tile = origin.current
    if (tile?.isConnected && tile.dataset.sticker === previous) tile.focus()
    else document.querySelector<HTMLElement>(`[data-sticker="${previous}"]`)?.focus()
  }, [drawer, selectedId])

  // Call as a tile opens the inspector, while that tile still has focus.
  return useCallback(() => {
    if (document.activeElement instanceof HTMLElement) origin.current = document.activeElement
  }, [])
}
