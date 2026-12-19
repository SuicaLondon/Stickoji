import { and, eq, exists, inArray, type SQL } from 'drizzle-orm'
import type { orm } from '../platform/db.js'
import { characters, stickerCharacters as links, stickers } from '../platform/schema.js'
import type { SearchCharacter, VariantFilter } from '../search/characters.js'
import { withVariants, effectiveVariant } from './variant-store.js'
import { linked } from './character-store.js'

type Store = ReturnType<typeof orm>
export async function characterCatalog(store: Store): Promise<SearchCharacter[]> {
  const rows = await store
    .select({
      id: characters.id,
      name: characters.name,
      aliases: characters.aliases,
      species: characters.species,
    })
    .from(characters)
    .orderBy(characters.name)
  return withVariants(store, rows)
}

export function hasCharacter(store: Store, id?: string, variants: VariantFilter[] = []) {
  let target
  if (id)
    target = and(
      eq(links.characterId, id),
      ...variants.filter((v) => v.characterId === id).map((v) => inArray(effectiveVariant, v.ids)),
    )
  return hasLinkedCharacter(store, target)
}

export function hasAnyCharacter(store: Store, ids: string[]) {
  return hasLinkedCharacter(store, inArray(links.characterId, ids))
}

function hasLinkedCharacter(store: Store, target?: SQL) {
  return exists(
    store
      .select({ id: links.characterId })
      .from(links)
      .where(and(eq(links.stickerId, stickers.id), linked, target)),
  )
}

export function matchesAll(store: Store, ids: string[], variants: VariantFilter[] = []) {
  return and(...ids.map((id) => hasCharacter(store, id, variants)))
}

export function visibleCharacterIds(store: Store, snapshot: string[]) {
  return store
    .selectDistinct({ id: links.characterId })
    .from(links)
    .where(and(inArray(links.stickerId, snapshot), linked))
}
