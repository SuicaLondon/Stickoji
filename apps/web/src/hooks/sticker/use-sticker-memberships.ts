import type { Sticker } from '../../types/api'
import { useMembership } from '../collections/use-membership'

// Why a collection lists the sticker: an override, or a followed set that contains it.
export type MembershipReason = 'include' | 'exclude' | 'set'

// The sticker's sets, and every collection that names it directly or through a set. Effective
// membership comes from each collection's API scope, and is certain only once every scope loaded.
export function useStickerMemberships(sticker: Sticker) {
  const { collections, sets, scopes, known, failed } = useMembership()
  const ownSets = sets.filter((set) => set.stickers.includes(sticker.id))
  const rows = collections.flatMap((collection) => {
    const override = collection.overrides.find((item) => item.stickerId === sticker.id)
    const viaSet = ownSets.some((set) => collection.sets.includes(set.id))
    if (override === undefined && !viaSet) return []
    const reason: MembershipReason = override?.mode ?? 'set'
    const member = scopes.get(collection.id)?.has(sticker.id) ?? false
    return [{ collection, member, reason }]
  })
  // The collections whose effective scope holds the sticker, as the API last answered. This,
  // not the rows' reasons, is whose search a publication reaches.
  const effective = collections.filter((collection) => scopes.get(collection.id)?.has(sticker.id))
  return { ownSets, rows, effective, known, failed }
}
