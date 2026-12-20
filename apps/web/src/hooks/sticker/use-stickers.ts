import { useQuery } from '@tanstack/react-query'
import { useCallback, useMemo } from 'react'
import { post } from '../../api/client'
import { keys } from '../../api/query-keys'
import { stickersQuery, type Snapshot } from '../../api/sync'
import type { Sticker } from '../../types/api'
import { useAction } from '../app/use-action'

export const useStickers = () => useQuery(stickersQuery)

// One fact about the library. The caller renders again only when that fact changes, not on
// every refresh of the stickers. Pass a stable `select`.
export const useStickerFact = <T>(select: (stickers: Sticker[]) => T) =>
  useQuery({
    ...stickersQuery,
    select: useCallback(({ items }: Snapshot<Sticker>) => select(items), [select]),
  }).data

// Stickers by ID, for screens that show jobs or search results next to their artwork.
export function useStickerMap() {
  const { data } = useStickers()
  return useMemo(() => new Map((data ?? []).map((sticker) => [sticker.id, sticker])), [data])
}

// Revision history is keyed by the active revision so a new revision refetches it.
export function useHistory(stickerId: string, activeRevision: string | null) {
  return useQuery({
    queryKey: [...keys.history, stickerId, activeRevision],
    queryFn: () => post('/stickers/history', { id: stickerId }),
  })
}

// Full history is fetched only when inspecting an individual sticker.
export function useActiveAnalyses(stickers: Sticker[]) {
  return useMemo(() => {
    const summaries = new Map<string, NonNullable<Sticker['summary']>>()
    for (const { id, summary } of stickers) {
      if (summary) summaries.set(id, summary)
    }
    return summaries
  }, [stickers])
}

export const useSaveTags = (id: string) =>
  useAction((tags: string[]) => post('/stickers/tags', { id, tags }), [keys.stickers])
