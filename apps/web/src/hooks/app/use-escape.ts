import { useEffect, useEffectEvent } from 'react'

// Whether an input method takes this key. Safari ends the composition first, so only the key code
// still tells.
export const isComposing = (event: KeyboardEvent) => event.isComposing || event.keyCode === 229

// Answers Escape in place of the browser. A dialog can prevent its cancel event only once or twice
// before Chromium closes it anyway, so the key must never reach it. The window hears the key
// wherever focus is, even after the focused control is gone.
export function useEscape(active: boolean, action: () => void) {
  const answer = useEffectEvent(action)
  useEffect(() => {
    if (!active) return
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      // Holding the key asks once, and cancelling an input method's composition asks nothing.
      if (!event.repeat && !isComposing(event)) answer()
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  }, [active])
}
