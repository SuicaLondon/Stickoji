import type { Collection, StickerSet } from '../../types/api'
import { combinedRetry } from '../../utils/shared/combined-retry'
import { useCollections, useScopes, useSets, type CatalogReadOptions } from './use-collections'

// Stable while loading, so memoized readers of the catalog do not recompute on every render.
const noCollections: Collection[] = []
const noSets: StickerSet[] = []
const noScopes = new Map<string, Set<string>>()

// A collection can be created in another tab between these independent reads.
// Never report a missing scope as an empty collection.
export function useMembership(options?: CatalogReadOptions) {
  const collections = useCollections(options)
  const sets = useSets(options)
  const scopes = useScopes(options)
  const list = collections.data ?? noCollections
  const members = scopes.data ?? noScopes
  const complete = members.size === list.length && list.every(({ id }) => members.has(id))
  // Every read has answered once. Unlike `known`, this holds through a refresh that finds a new
  // collection but not its members.
  const loaded =
    collections.data !== undefined && sets.data !== undefined && scopes.data !== undefined
  const known = loaded && complete
  let failed = combinedRetry([collections, sets, scopes])
  if (
    !failed &&
    collections.data &&
    scopes.data &&
    !complete &&
    !collections.isFetching &&
    !scopes.isFetching
  ) {
    failed = {
      error: new Error('Collection membership changed while loading.'),
      isFetching: false,
      refetch: () => Promise.all([collections.refetch(), scopes.refetch()]),
    }
  }
  return {
    collections: list,
    listed: collections.isSuccess,
    sets: sets.data ?? noSets,
    scopes: members,
    loaded,
    known,
    failed,
  }
}
