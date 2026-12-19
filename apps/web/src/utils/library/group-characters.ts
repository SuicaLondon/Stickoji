import type { Sticker } from '../../types/api'
import type { CharacterEntry } from '../characters/character-entries'

// A character that some stickers of a group show, and on how many of them.
export type GroupCharacter = { entry: CharacterEntry; count: number }

// Who shows on a group's stickers: each character linked to one of them, by an AI match or a
// manual inclusion, with how many of them it is on. The most frequent come first, and equal
// counts keep the catalog's order, which is by name.
export function charactersOn(entries: CharacterEntry[], stickers: Sticker[]): GroupCharacter[] {
  const ids = new Set(stickers.map((sticker) => sticker.id))
  return entries
    .flatMap((entry) => {
      const count = entry.linked.filter((appearance) => ids.has(appearance.sticker.id)).length
      if (count === 0) return []
      return [{ entry, count }]
    })
    .sort((a, b) => b.count - a.count)
}
