import type { Sticker } from '../../types/api'
import { inAnyCollection } from '../../utils/collections/scopes'
import { useSets } from '../collections/use-collections'
import { useMembership } from '../collections/use-membership'

// Why a collection lists the sticker: an override, or a followed set that contains it.
export type MembershipReason = 'include' | 'exclude' | 'set'

// The sticker's sets, and every collection that names it directly or through a set, or has it as
// a member. Effective membership comes from each collection's API scope, and is certain only once
// every scope loaded.
export function useStickerMemberships(sticker: Sticker) {
  const { collections, sets, scopes, loaded, known, failed } = useMembership()
  // Read here, so refreshing the sets renders only what shows this sticker.
  const setsQuery = useSets()
  const ownSets = sets.filter((set) => set.stickers.includes(sticker.id))
  const rows = collections.flatMap((collection) => {
    const override = collection.overrides.find((item) => item.stickerId === sticker.id)
    const viaSet = ownSets.some((set) => collection.sets.includes(set.id))
    const member = scopes.get(collection.id)?.has(sticker.id) ?? false
    if (override === undefined && !viaSet && !member) return []
    // An outdated read can miss the rule or the set that makes the sticker a member.
    let reason: MembershipReason | undefined = override?.mode
    if (viaSet) reason ??= 'set'
    return [{ collection, member, reason }]
  })
  // "None" can be older than what it leaves out. Every import puts its stickers in a set, so one
  // in no set may be new until the sets load again. The scopes can also name a collection that the
  // catalog does not list yet.
  const setsCurrent = setsQuery.isSuccess && !setsQuery.isFetching
  const setsKnown = loaded && (ownSets.length > 0 || setsCurrent)
  const rowsKnown =
    loaded && (rows.length > 0 || (setsKnown && !inAnyCollection(sticker.id, scopes)))
  // The collections whose effective scope holds the sticker, as the API last answered. This,
  // not the rows' reasons, is whose search a publication reaches.
  const effective = collections.filter((collection) => scopes.get(collection.id)?.has(sticker.id))
  return { ownSets, setsKnown, rows, rowsKnown, effective, known, failed }
}
