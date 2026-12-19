import type { Collection } from '../../types/api'
import { collectionPages } from '../../utils/collections/collection-pages'
import { combinedRetry } from '../../utils/shared/combined-retry'
import { useStickers } from '../sticker/use-stickers'
import { useMembership } from './use-membership'

// Every collection as its own page shows it. `pageOf` answers once the whole catalog has loaded.
export function useCollectionPages() {
  const { collections, listed, sets, scopes, known, failed } = useMembership()
  const stickers = useStickers()
  const pages = new Map<string, ReturnType<typeof collectionPages>[number]>()
  if (known && stickers.data)
    for (const page of collectionPages({ collections, sets, stickers: stickers.data, scopes }))
      pages.set(page.collection.id, page)
  return {
    collections,
    listed,
    pageOf: ({ id }: Pick<Collection, 'id'>) => pages.get(id),
    failed: failed ?? combinedRetry([stickers]),
  }
}
