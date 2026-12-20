import { combinedRetry } from '../../utils/shared/combined-retry'
import { useCollections, useScopes, useSets } from './use-collections'

// A collection can be created in another tab between these independent reads.
// Never report a missing scope as an empty collection.
export function useMembership() {
  const collections = useCollections()
  const sets = useSets()
  const scopes = useScopes()
  const list = collections.data ?? []
  const members = scopes.data ?? new Map<string, Set<string>>()
  const complete = members.size === list.length && list.every(({ id }) => members.has(id))
  const known =
    collections.data !== undefined &&
    sets.data !== undefined &&
    scopes.data !== undefined &&
    complete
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
    sets: sets.data ?? [],
    scopes: members,
    known,
    failed,
  }
}
