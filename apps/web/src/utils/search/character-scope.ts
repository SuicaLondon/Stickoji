import type { CharacterEntry } from '../characters/character-entries'

// Characters a search can require: those linked to at least one sticker in the chosen scope,
// with how many of its stickers they appear on. Choosing a character never widens the scope.
export function scopedCharacters(entries: CharacterEntry[], scope: Set<string>) {
  return entries.flatMap((entry) => {
    const count = entry.linked.filter((appearance) => scope.has(appearance.sticker.id)).length
    if (count === 0) return []
    return [{ entry, count }]
  })
}

// The stickers in scope that show every chosen character, since search requires them all.
export function stickersWithAll(entries: CharacterEntry[], chosen: string[], scope: Set<string>) {
  const required = entries.filter((entry) => chosen.includes(entry.character.id))
  return [...scope].filter((id) =>
    required.every((entry) => entry.linked.some((appearance) => appearance.sticker.id === id)),
  )
}

// What a search of this scope reads from the characters, as one key. Search narrows a query by
// any name or alias it mentions, even with no character chosen, and it reads the names of every
// profile, in the scope or not: a name the query mentions that two profiles share leaves nothing
// to find. So every profile adds its name and aliases. Characters on stickers in the scope also
// add their species, which the agent reads as hints, and those stickers. The parts are sorted,
// so a refetch that changes nothing keeps the key. It stays unknown until the profiles have
// loaded, and the scope as well when there are profiles to place in it.
export function castKey(entries: CharacterEntry[] | undefined, scope: string[] | undefined) {
  if (entries === undefined) return undefined
  if (entries.length === 0) return ''
  if (scope === undefined) return undefined
  const ids = new Set(scope)
  return entries
    .map(({ character, linked }) => {
      const names = [character.id, character.name, [...character.aliases].sort()]
      const shown = linked.map((appearance) => appearance.sticker.id).filter((id) => ids.has(id))
      if (shown.length === 0) return JSON.stringify(names)
      if (character.variants?.length) {
        const variants = character.variants.map((v) => [v.id, v.name, v.aliases, v.costume])
        const assignments = linked
          .filter((a) => ids.has(a.sticker.id) && a.binding.variantId)
          .map((a) => [a.sticker.id, a.binding.variantId])
          .sort()
        return JSON.stringify([...names, character.species, shown.sort(), variants, assignments])
      }
      return JSON.stringify([...names, character.species, shown.sort()])
    })
    .sort()
    .join('\n')
}

// The characters a link asks for that the scope can still satisfy. Until the scope and the
// profiles have loaded, the link is taken as it is, and search waits.
export function chosenCharacters(
  requested: string[],
  available: { entry: CharacterEntry }[],
  known: boolean,
) {
  if (!known) return requested
  const ids = new Set(available.map((item) => item.entry.character.id))
  return requested.filter((id) => ids.has(id))
}
