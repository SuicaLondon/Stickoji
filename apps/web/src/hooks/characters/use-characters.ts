import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { useContext } from 'react'
import { ApiError, assertAccount, get, post } from '../../api/client'
import { keys } from '../../api/query-keys'
import type { BindingMode, CharacterInput, CharacterUpdate, DraftRequest } from '../../types/api'
import { limits } from '../../utils/characters/character-form'
import { AccountContext } from '../app/use-access'
import { useAction } from '../app/use-action'
import type { CatalogReadOptions } from '../collections/use-collections'

export const charactersQuery = queryOptions({
  queryKey: keys.characters,
  queryFn: () => get('/characters'),
})

export const useCharacters = (options?: CatalogReadOptions) =>
  useQuery({ ...charactersQuery, ...options })

// The character as it is now, for a save that builds on what others saved. Not a refetch, because
// one that gets interrupted resolves with the older profile instead.
export async function readCharacter(client: QueryClient, id: string) {
  const list = await get('/characters')
  client.setQueryData(charactersQuery.queryKey, list)
  const now = list.find((character) => character.id === id)
  if (!now) throw new ApiError(404, 'Record not found.')
  return now
}

export const useCharacterBindings = () =>
  useQuery({
    queryKey: keys.characterBindings,
    queryFn: ({ signal }) => get('/characters/bindings', undefined, signal),
  })

export const useUnidentified = () =>
  useQuery({
    queryKey: keys.unidentified,
    queryFn: ({ signal }) => get('/characters/unidentified', undefined, signal),
  })

// Deleting a profile also drops its bindings, so both lists refresh after any profile change.
export const profileKeys = [keys.characters, keys.characterBindings]

// The refresh after a change can be slow or fail, so onAccepted runs as soon as the API has it.
const useProfileAction = <Input, Output>(
  run: (input: Input) => Promise<Output>,
  onAccepted?: (input: Input) => void,
) =>
  useAction(async (input: Input) => {
    const output = await run(input)
    onAccepted?.(input)
    return output
  }, profileKeys)

export const useCreateCharacter = (onAccepted: () => void) =>
  useProfileAction((input: CharacterInput) => post('/characters', input), onAccepted)

// The API replaces the whole list of references, so `newReference` joins the list as it is now. One
// that has the sticker already, or no room for it, stays as it is.
export function useUpdateCharacter() {
  const client = useQueryClient()
  const userId = useContext(AccountContext)?.userId
  return useProfileAction(
    async ({ newReference, ...input }: CharacterUpdate & { newReference?: string }) => {
      if (newReference !== undefined) {
        const { referenceStickerIds: now } = await readCharacter(client, input.id)
        // Another account can have signed in since, and a read names none.
        assertAccount(userId)
        if (now.includes(newReference) || now.length >= limits.references) return
        input.referenceStickerIds = [...now, newReference]
      }
      await post('/characters/update', input)
    },
  )
}

export const useDeleteCharacter = (onAccepted: () => void) =>
  useProfileAction((id: string) => post('/characters/delete', { id }), onAccepted)

export const useDeleteVariant = (onAccepted: (id: string) => void) =>
  useProfileAction((id: string) => post('/characters/variants/delete', { id }), onAccepted)

// A collection link only makes the character a candidate for future analysis. It never changes
// a sticker's binding and never queues work.
export const useLinkCharacter = () =>
  useAction(
    (input: { characterId: string; collectionId: string; linked: boolean }) =>
      post('/characters/collection', input),
    [keys.characters],
  )

// Include and exclude are manual decisions that survive reanalysis; inherit returns the stickers
// to the current AI match.
export const useBindStickers = () =>
  useAction(
    (input: {
      characterId: string
      stickerIds: string[]
      mode: BindingMode
      variantId?: string | null
    }) => post('/characters/stickers', input),
    [keys.characterBindings],
  )

// A stale revision is refused, so the sticker and its subjects refresh either way.
export const useReviewSticker = () =>
  useAction(
    (input: { stickerId: string; revisionId: string }) => post('/characters/review', input),
    [keys.unidentified, keys.stickers],
  )

// What a draft would cost. This call is free and makes no provider request.
export function useDraftPreview(input: DraftRequest, enabled: boolean) {
  return useQuery({
    queryKey: [...keys.characterDraftPreview, input],
    queryFn: () => post('/characters/draft/preview', input),
    enabled,
    staleTime: Infinity,
    gcTime: 0,
  })
}

// A paid request. It returns a draft for the form and saves nothing, and it is never retried.
export const useDraftCharacter = () =>
  useMutation({
    mutationFn: (input: DraftRequest) => post('/characters/draft', { ...input, confirmed: true }),
    retry: 0,
  })

export type BindStickers = ReturnType<typeof useBindStickers>
export type LinkCharacter = ReturnType<typeof useLinkCharacter>
export type UpdateCharacter = ReturnType<typeof useUpdateCharacter>
