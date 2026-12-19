import { useSyncExternalStore } from 'react'

// Tracks a CSS media query, for behavior that must follow a responsive layout change.
export function useMediaQuery(query: string) {
  return useSyncExternalStore(
    (notify) => {
      const list = window.matchMedia(query)
      list.addEventListener('change', notify)
      return () => list.removeEventListener('change', notify)
    },
    () => window.matchMedia(query).matches,
  )
}

// Below Tailwind's xl breakpoint the sticker inspector covers the library as a drawer.
export const drawerQuery = '(width < 80rem)'
