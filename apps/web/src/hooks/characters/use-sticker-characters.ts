import type { Sticker } from '../../types/api'
import { addableCharacters, stickerIdentities } from '../../utils/characters/sticker-identities'
import { combinedRetry } from '../../utils/shared/combined-retry'
import { useCharacterCatalog } from './use-character-catalog'
import {
  useBindStickers,
  useReviewSticker,
  useUnidentified,
  useUpdateCharacter,
} from './use-characters'

// The characters on one sticker, the ones that could still be added, and the subjects its
// current analysis could not identify. These are current bindings, kept apart from the names
// the analysis itself recorded.
export function useStickerCharacters(sticker: Sticker) {
  const catalog = useCharacterCatalog()
  const unidentified = useUnidentified()
  const entries = catalog.entries ?? []
  const identities = stickerIdentities(sticker.id, entries, catalog.bindings)
  return {
    loaded: catalog.entries !== undefined,
    identities,
    addable: addableCharacters(entries, identities),
    hasCharacters: entries.length > 0,
    unresolved: unidentified.data?.find((item) => item.stickerId === sticker.id),
    bind: useBindStickers(),
    update: useUpdateCharacter(),
    review: useReviewSticker(),
    failed: catalog.failed ?? combinedRetry([unidentified]),
  }
}

export type StickerCharacters = ReturnType<typeof useStickerCharacters>
