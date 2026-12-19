import { useState } from 'react'

// True while the pointer is over the element or it has keyboard focus. Spread `bind` on it.
export function useHoverFocus() {
  const [active, setActive] = useState(false)
  const on = () => setActive(true)
  const off = () => setActive(false)
  return { active, bind: { onMouseEnter: on, onMouseLeave: off, onFocus: on, onBlur: off } }
}
