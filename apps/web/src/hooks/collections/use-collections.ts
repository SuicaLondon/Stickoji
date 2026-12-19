import { useQueries, useQuery } from '@tanstack/react-query'
import { get, post } from '../../api/client'
import { keys } from '../../api/query-keys'
import type { MembershipMode } from '../../utils/collections/collection-members'
import { useAction } from '../app/use-action'

export const useSets = () => useQuery({ queryKey: keys.sets, queryFn: () => get('/sets') })

export const useCollections = () =>
  useQuery({ queryKey: keys.collections, queryFn: () => get('/collections') })

// Effective members of the given collections, as decided by the API.
export function useScope(collections: string[]) {
  return useQuery({
    queryKey: [...keys.scope, [...collections].sort()],
    queryFn: () => post('/scope', { collections }),
    enabled: collections.length > 0,
  })
}

// One scope per collection, to tell which collections a sticker is effectively in.
export function useScopes(collections: string[]) {
  return useQueries({
    queries: collections.map((id) => ({
      queryKey: [...keys.scope, [id]],
      queryFn: () => post('/scope', { collections: [id] }),
    })),
  })
}

export const useCreateCollection = () =>
  useAction((name: string) => post('/collections', { name }), [keys.collections])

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
