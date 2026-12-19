import type { Character, CharacterBinding, Collection, Sticker, StickerSet } from '../../types/api'
import { bySet } from '../library/library-groups'

// One sticker's binding to a character, with its artwork.
export type Appearance = { sticker: Sticker; binding: CharacterBinding }

// A sticker set the character appears in, derived from its linked stickers. Each sticker sits in
// the first set that holds it, and stickers outside every set close the list.
export type SetAppearances = { key: string; set: StickerSet | undefined; appearances: Appearance[] }

// A character as every screen shows it.
export type CharacterEntry = {
  character: Character
  avatar: Sticker | undefined
  // What stands for the character: its avatar, else its first reference, else its first sticker.
  photo: Sticker | undefined
  references: Sticker[]
  // Stickers that show the character, from an AI match or a manual inclusion.
  linked: Appearance[]
  // Manual exclusions stay visible, so they can be corrected.
  excluded: Appearance[]
  collections: Collection[]
  sets: SetAppearances[]
  // Every set holding a linked sticker, also those that lent their sticker to an earlier set.
  setCount: number
}

export type CharacterCatalog = {
  characters: Character[]
  bindings: CharacterBinding[]
  // Every sticker of the library, in library order.
  stickers: Sticker[]
  sets: StickerSet[]
  collections: Collection[]
}

function bindingsOf(bindings: CharacterBinding[]) {
  const byCharacter = new Map<string, Map<string, CharacterBinding>>()
  for (const binding of bindings) {
    const own = byCharacter.get(binding.characterId) ?? new Map<string, CharacterBinding>()
    own.set(binding.stickerId, binding)
    byCharacter.set(binding.characterId, own)
  }
  return byCharacter
}

// The character's bindings in library order, split into linked stickers and exclusions.
function appearancesOf(stickers: Sticker[], own: Map<string, CharacterBinding> | undefined) {
  const linked: Appearance[] = []
  const excluded: Appearance[] = []
  for (const sticker of stickers) {
    const binding = own?.get(sticker.id)
    if (binding?.linked) linked.push({ sticker, binding })
    else if (binding?.manual === 'exclude') excluded.push({ sticker, binding })
  }
  return { linked, excluded }
}

function setsOf(linked: Appearance[], sets: StickerSet[]): SetAppearances[] {
  const byId = new Map(linked.map((appearance) => [appearance.sticker.id, appearance]))
  return bySet(
    linked.map((appearance) => appearance.sticker),
    sets,
  ).map((group) => ({
    key: group.key,
    set: group.set,
    appearances: group.stickers.flatMap((sticker) => byId.get(sticker.id) ?? []),
  }))
}

export function characterEntries(catalog: CharacterCatalog): CharacterEntry[] {
  const stickers = new Map(catalog.stickers.map((sticker) => [sticker.id, sticker]))
  const collections = new Map(catalog.collections.map((collection) => [collection.id, collection]))
  const bindings = bindingsOf(catalog.bindings)
  return catalog.characters.map((character) => {
    const { linked, excluded } = appearancesOf(catalog.stickers, bindings.get(character.id))
    const references = character.referenceStickerIds.flatMap((id) => stickers.get(id) ?? [])
    let avatar: Sticker | undefined
    if (character.avatarStickerId !== null) avatar = stickers.get(character.avatarStickerId)
    const ids = new Set(linked.map((appearance) => appearance.sticker.id))
    return {
      character,
      avatar,
      photo: avatar ?? references.at(0) ?? linked.at(0)?.sticker,
      references,
      linked,
      excluded,
      collections: character.collectionIds.flatMap((id) => collections.get(id) ?? []),
      sets: setsOf(linked, catalog.sets),
      setCount: catalog.sets.filter((set) => set.stickers.some((id) => ids.has(id))).length,
    }
  })
}
