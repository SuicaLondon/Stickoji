import { queryOptions, useMutation, useQuery } from '@tanstack/react-query'
import { get, post } from '../../api/client'
import { keys } from '../../api/query-keys'
import type {
  VariantInput,
  BindingMode,
  CharacterInput,
  CharacterUpdate,
  DraftRequest,
} from '../../types/api'
import { useAction } from '../app/use-action'
import type { CatalogReadOptions } from '../collections/use-collections'

export const charactersQuery = queryOptions({
  queryKey: keys.characters,
  queryFn: () => get('/characters'),
})

export const useCharacters = (options?: CatalogReadOptions) =>
  useQuery({ ...charactersQuery, ...options })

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
const profileKeys = [keys.characters, keys.characterBindings]

export const useCreateCharacter = () =>
  useAction((input: CharacterInput) => post('/characters', input), profileKeys)

export const useUpdateCharacter = () =>
  useAction((input: CharacterUpdate) => post('/characters/update', input), profileKeys)

export const useDeleteCharacter = () =>
  useAction((id: string) => post('/characters/delete', { id }), profileKeys)

export const useSaveVariant = () =>
  useAction((input: VariantInput) => post('/characters/variants', input), profileKeys)
export const useDeleteVariant = () =>
  useAction((id: string) => post('/characters/variants/delete', { id }), profileKeys)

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
