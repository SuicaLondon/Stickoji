import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useMemo } from 'react'
import { ApiError, post } from '../../api/client'
import { keys } from '../../api/query-keys'
import { stickersQuery, type Snapshot } from '../../api/sync'
import type { Sticker } from '../../types/api'
import { withEdits, type TagEdits } from '../../utils/sticker/tag-edits'
import { useAction } from '../app/use-action'
import { useGone } from '../app/use-gone'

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

// The API replaces the whole list, so your edits go onto the tags read just before the save.
export function useSaveTags(id: string) {
  const client = useQueryClient()
  const gone = useGone()
  return useAction(
    async (edits: TagEdits) => {
      // Read them here: a refetch that gets interrupted resolves with the older tags instead.
      const snapshot = client.getQueryData(stickersQuery.queryKey)
      const { items, reset } = await post('/stickers/sync', { cursor: snapshot?.cursor })
      let latest = items.find((sticker) => sticker.id === id)
      if (!latest && !reset) latest = snapshot?.items.find((sticker) => sticker.id === id)
      if (!latest) throw new ApiError(404, 'Record not found.')
      if (gone.current) return
      const tags = withEdits(latest.manual_tags, edits)
      const { manual_tags } = await post('/stickers/tags', { id, tags })
      // The refresh that follows can fail, so show what the API accepted right away. Not over a
      // refresh that ended first: it can hold a later change, which its cursor never brings again.
      client.setQueryData(stickersQuery.queryKey, (current) => {
        if (!current || current.cursor !== snapshot?.cursor) return
        const items = current.items.map((sticker) => {
          if (sticker.id === id) return { ...sticker, manual_tags }
          return sticker
        })
        return { ...current, items }
      })
    },
    [keys.stickers],
  )
}
