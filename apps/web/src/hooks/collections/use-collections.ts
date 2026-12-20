import { useQuery } from '@tanstack/react-query'
import { get, post } from '../../api/client'
import { keys } from '../../api/query-keys'
import type { GetResponse } from '../../types/api'
import type { MembershipMode } from '../../utils/collections/collection-members'
import { useAction } from '../app/use-action'

// An album mounts more readers when its collection arrives. Share the initial
// response across those mounts. Mutations still invalidate it immediately.
const catalogStaleTime = 3000

export const useSets = () =>
  useQuery({ queryKey: keys.sets, queryFn: () => get('/sets'), staleTime: catalogStaleTime })

export const useCollections = () =>
  useQuery({
    queryKey: keys.collections,
    queryFn: () => get('/collections'),
    staleTime: catalogStaleTime,
  })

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

export const useScopes = () =>
  useQuery({
    queryKey: [...keys.scope, 'all'],
    queryFn: () => get('/scope'),
    select: indexScopes,
    staleTime: catalogStaleTime,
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
