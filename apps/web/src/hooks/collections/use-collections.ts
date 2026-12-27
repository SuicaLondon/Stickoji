import { queryOptions, useQuery } from '@tanstack/react-query'
import { get, post } from '../../api/client'
import { keys } from '../../api/query-keys'
import type { GetResponse } from '../../types/api'
import type { MembershipMode } from '../../utils/collections/collection-members'
import { useAction } from '../app/use-action'

// Nested album components already have a reader on the page. New pages and
// pickers must still check for changes made elsewhere, even on fast navigation.
export type CatalogReadOptions = { refetchOnMount?: boolean }

export const useSets = (options?: CatalogReadOptions) =>
  useQuery({ queryKey: keys.sets, queryFn: () => get('/sets'), ...options })

export const collectionsQuery = queryOptions({
  queryKey: keys.collections,
  queryFn: () => get('/collections'),
})

export const useCollections = (options?: CatalogReadOptions) =>
  useQuery({ ...collectionsQuery, ...options })

// Effective members of the given collections, as decided by the API.
export function useScope(collections: string[]) {
  return useQuery({
    queryKey: [...keys.scope, [...collections].sort()],
    queryFn: () => post('/scope', { collections }),
    enabled: collections.length > 0,
  })
}

// Load every collection's members alongside the catalog. Search still requests a selected union.
function indexScopes(rows: GetResponse<'/scope'>) {
  return new Map(rows.map(({ collectionId, stickerIds }) => [collectionId, new Set(stickerIds)]))
}

export const useScopes = (options?: CatalogReadOptions) =>
  useQuery({
    queryKey: [...keys.scope, 'all'],
    queryFn: () => get('/scope'),
    select: indexScopes,
    ...options,
  })

export const useCreateCollection = () =>
  useAction((name: string) => post('/collections', { name }), [keys.collections, keys.scope])

export const useFollowSet = (collectionId: string) =>
  useAction(
    (input: { setId: string; follow: boolean }) =>
      post('/collections/set', { collectionId, ...input }),
    [keys.collections, keys.scope],
  )

// The same change from the set's side: any collection can follow or unfollow this one set.
export const useCollectionFollow = (setId: string) =>
  useAction(
    (input: { collectionId: string; follow: boolean }) =>
      post('/collections/set', { setId, ...input }),
    [keys.collections, keys.scope],
  )

export const useSetMembership = (collectionId: string) =>
  useAction(
    (input: { stickerId: string; mode: MembershipMode }) =>
      post('/collections/sticker', { collectionId, ...input }),
    [keys.collections, keys.scope],
  )

export type FollowSet = ReturnType<typeof useFollowSet>
export type CollectionFollow = ReturnType<typeof useCollectionFollow>
export type SetMembership = ReturnType<typeof useSetMembership>
