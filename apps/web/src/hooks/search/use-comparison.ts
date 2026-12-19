import { createContext, useContext } from 'react'
import type { SearchMode, Sticker } from '../../types/api'

// What every result row needs from the whole comparison: the sticker art, which modes found each
// sticker, and the sticker under the pointer or focus, so all four lanes can mark it together.
export type Comparison = {
  stickers: Map<string, Sticker>
  found: Map<string, SearchMode[]>
  linked: string | null
  link: (id: string | null) => void
}

export const ComparisonContext = createContext<Comparison | null>(null)

export function useComparison() {
  const value = useContext(ComparisonContext)
  if (!value) throw new Error('useComparison must be used inside a comparison.')
  return value
}
