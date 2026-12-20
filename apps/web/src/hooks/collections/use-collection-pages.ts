import { useMemo } from 'react'
import type { Collection } from '../../types/api'
import { collectionPages, type CollectionPage } from '../../utils/collections/collection-pages'
import { combinedRetry } from '../../utils/shared/combined-retry'
import { useStickers } from '../sticker/use-stickers'
import { useMembership } from './use-membership'

// Every collection as its own page shows it. `pageOf` answers once the whole catalog has loaded.
// The pages are rebuilt only when the collections, sets, stickers or membership change.
export function useCollectionPages() {
  const { collections, listed, sets, scopes, known, failed } = useMembership()
  const stickers = useStickers()
  const data = stickers.data
  const pageOf = useMemo(() => {
    const pages = new Map<string, CollectionPage>()
    if (known && data)
      for (const page of collectionPages({ collections, sets, stickers: data, scopes }))
        pages.set(page.collection.id, page)
    return ({ id }: Pick<Collection, 'id'>) => pages.get(id)
  }, [collections, sets, data, scopes, known])
  return {
    collections,
    listed,
    pageOf,
    failed: failed ?? combinedRetry([stickers]),
  }
}
