import type { BindingMode, CharacterBinding } from '../../types/api'
import type { CharacterEntry } from './character-entries'

// How a character came to be on a sticker. A manual decision outranks the AI match and survives
// reanalysis; an exclusion stays listed so it can be undone.
export type IdentityState = 'inferred' | 'included' | 'confirmed' | 'excluded'

export type StickerIdentity = { entry: CharacterEntry; state: IdentityState; inferred: boolean }

export function identityState({ manual, inferred }: CharacterBinding): IdentityState {
  if (manual === 'exclude') return 'excluded'
  if (manual === 'include' && inferred) return 'confirmed'
  if (manual === 'include') return 'included'
  return 'inferred'
}

// The characters bound to one sticker: linked ones first, then exclusions, each by name.
export function stickerIdentities(
  stickerId: string,
  entries: CharacterEntry[],
  bindings: CharacterBinding[],
): StickerIdentity[] {
  const byId = new Map(entries.map((entry) => [entry.character.id, entry]))
  const rows = bindings.flatMap((binding) => {
    const entry = byId.get(binding.characterId)
    if (binding.stickerId !== stickerId || entry === undefined) return []
    return [{ entry, state: identityState(binding), inferred: binding.inferred }]
  })
  const linked = rows.filter((row) => row.state !== 'excluded')
  const excluded = rows.filter((row) => row.state === 'excluded')
  return [...linked, ...excluded]
}

// Characters with no decision on this sticker yet. An excluded one comes back from its own row.
export function addableCharacters(entries: CharacterEntry[], identities: StickerIdentity[]) {
  const bound = new Set(identities.map((row) => row.entry.character.id))
  return entries.filter((entry) => !bound.has(entry.character.id))
}

// Removing a character the AI matched records an exclusion, which survives reanalysis. Removing
// one only you added drops your own decision, as dropping a pick does in a collection.
export function removalMode({ inferred }: Pick<CharacterBinding, 'inferred'>): BindingMode {
  if (inferred) return 'exclude'
  return 'inherit'
}
