import { useEffect, useId, useRef, useState, type FocusEvent, type RefObject } from 'react'
import { previewPosition, type PreviewPosition } from '../../utils/shared/preview-position'

// The pointer rests this long on the anchor before the card opens, so passing over a list opens
// nothing, and has this long to cross from the anchor to the card.
const openDelay = 300
const closeDelay = 150
// The card's width beside a side panel and its distance from the panel, in rem.
const cardWidth = 24
const cardGap = 0.75

export type HoverCardProps = {
  id: string
  role: 'tooltip'
  style: PreviewPosition | undefined
  onMouseEnter: () => void
  onMouseLeave: () => void
}

// The nearest ancestor that scrolls: the side panel the card floats beside.
function scrollArea(node: HTMLElement) {
  for (let parent = node.parentElement; parent !== null; parent = parent.parentElement)
    if (/auto|scroll/.test(getComputedStyle(parent).overflowY)) return parent
  return document.documentElement
}

function place(anchor: HTMLElement) {
  const root = document.documentElement
  const rem = Number.parseFloat(getComputedStyle(root).fontSize)
  return previewPosition(
    anchor.getBoundingClientRect(),
    scrollArea(anchor).getBoundingClientRect(),
    { width: root.clientWidth, height: root.clientHeight },
    { width: cardWidth * rem, gap: cardGap * rem },
  )
}

// A preview card for an anchor in a side panel, such as a character's name. It opens while the
// pointer rests on the anchor or the anchor has keyboard focus, and stays while the pointer is over
// the card. Escape closes the card and nothing else, so a drawer around it stays open. Scrolling or
// resizing closes it, since it would no longer sit by its anchor. Spread `trigger` on the anchor
// and `card` on the card.
export function useHoverCard(anchor: RefObject<HTMLElement | null>) {
  const id = useId()
  const timer = useRef(0)
  const [position, setPosition] = useState<PreviewPosition>()
  const open = position !== undefined
  const keep = () => window.clearTimeout(timer.current)
  const later = (action: () => void, delay: number) => {
    keep()
    timer.current = window.setTimeout(action, delay)
  }
  const show = () => {
    if (open) {
      keep()
      return
    }
    later(() => {
      if (anchor.current !== null) setPosition(place(anchor.current))
    }, openDelay)
  }
  const hide = () => later(() => setPosition(undefined), closeDelay)

  useEffect(() => {
    if (!open) return
    const close = () => {
      window.clearTimeout(timer.current)
      setPosition(undefined)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      close()
    }
    window.addEventListener('keydown', escape, true)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('keydown', escape, true)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [open])

  let describedBy: string | undefined
  if (open) describedBy = id
  const card: HoverCardProps = {
    id,
    role: 'tooltip',
    style: position,
    onMouseEnter: keep,
    onMouseLeave: hide,
  }
  return {
    open,
    describedBy,
    card,
    trigger: {
      onMouseEnter: show,
      onMouseLeave: hide,
      onFocus: (event: FocusEvent<HTMLElement>) => {
        if (event.currentTarget.matches(':focus-visible')) show()
      },
      onBlur: hide,
    },
  }
}
