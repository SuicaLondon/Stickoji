import { useCallback, useState } from 'react'

// How far beyond the visible part of its scroll area an element counts as near, in heights of
// that area. Content mounts this far ahead, so fast scrolling rarely meets an empty slot.
const reach = 2

type Watch = { observer: IntersectionObserver; listeners: Map<Element, (near: boolean) => void> }
const watches = new Map<Element | null, Watch>()

// The closest ancestor that scrolls, or null for the page itself.
function scrollParent(element: HTMLElement) {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const { overflowY } = getComputedStyle(parent)
    if (overflowY === 'auto' || overflowY === 'scroll') return parent
  }
  return null
}

function bounds(root: Element | null) {
  if (root) return root.getBoundingClientRect()
  return new DOMRect(0, 0, window.innerWidth, window.innerHeight)
}

function isNear(element: Element, root: Element | null) {
  const area = bounds(root)
  const box = element.getBoundingClientRect()
  const margin = area.height * reach
  return box.bottom >= area.top - margin && box.top <= area.bottom + margin
}

// One observer per scroll area serves every element in it.
function watch(element: Element, root: Element | null, onChange: (near: boolean) => void) {
  let entry = watches.get(root)
  if (!entry) {
    const listeners = new Map<Element, (near: boolean) => void>()
    const observer = new IntersectionObserver(
      (changes) => {
        for (const change of changes) listeners.get(change.target)?.(change.isIntersecting)
      },
      { root, rootMargin: `${reach * 100}% 0px` },
    )
    entry = { observer, listeners }
    watches.set(root, entry)
  }
  const { observer, listeners } = entry
  listeners.set(element, onChange)
  observer.observe(element)
  return () => {
    listeners.delete(element)
    observer.unobserve(element)
    if (listeners.size > 0) return
    observer.disconnect()
    watches.delete(root)
  }
}

// Whether the element is within reach of what its scroll area shows. The first answer arrives
// before the first paint, so content in view never flashes empty. An element that holds focus
// stays near, so scrolling away never takes focus from it. Attach the returned ref to an element
// that stays mounted whichever content it shows.
export function useNearScrollArea(pinned: boolean) {
  const [near, setNear] = useState(false)
  const attach = useCallback(
    (element: HTMLElement | null) => {
      if (!element) return
      if (pinned || typeof IntersectionObserver === 'undefined') {
        setNear(true)
        return
      }
      const root = scrollParent(element)
      // After unpinning, keep the grid mounted through focus restoration. The first
      // observer callback can release it if focus and the viewport are both elsewhere.
      if (isNear(element, root)) setNear(true)
      return watch(element, root, (value) =>
        setNear(value || element.contains(document.activeElement)),
      )
    },
    [pinned],
  )
  return [attach, near] as const
}
