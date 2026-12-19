import { combinedRetry } from '../../utils/shared/combined-retry'
import { useCollections, useScopes, useSets } from './use-collections'

// Which collections contain which stickers, known once every collection's API scope loaded.
export function useMembership() {
  const collections = useCollections()
  const sets = useSets()
  const list = collections.data ?? []
  const scopes = useScopes(list.map((collection) => collection.id))
  const queries = [collections, sets, ...scopes]
  const known = queries.every((query) => query.data !== undefined)
  const members = new Map(
    list.map((collection, index) => [
      collection.id,
      new Set(scopes[index]?.data?.stickerIds ?? []),
    ]),
  )
  return {
    collections: list,
    // The list itself loads before its scopes, so a screen can name collections early.
    listed: collections.isSuccess,
    sets: sets.data ?? [],
    scopes: members,
    known,
    failed: combinedRetry(queries),
  }
}
