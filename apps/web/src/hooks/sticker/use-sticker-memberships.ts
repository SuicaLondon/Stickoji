import type { FetchStatus } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import type { Sticker } from '../../types/api'
import { inAnyCollection } from '../../utils/collections/scopes'
import { useCollections, useScopes, useSets } from '../collections/use-collections'
import { useMembership } from '../collections/use-membership'

// Why a collection lists the sticker: an override, or a followed set that contains it.
export type MembershipReason = 'include' | 'exclude' | 'set'

// Starts no request of its own, so it reports one only while it runs.
const passive = { refetchOnMount: false }

// `isFetching` is also false for a refresh that waits for the connection.
const isCurrent = ({ isSuccess, fetchStatus }: { isSuccess: boolean; fetchStatus: FetchStatus }) =>
  isSuccess && fetchStatus === 'idle'

// The sticker's sets, and every collection that names it directly or through a set, or has it as
// a member. Effective membership comes from each collection's API scope, and is certain only once
// every scope loaded.
export function useStickerMemberships(sticker: Sticker) {
  const { collections, sets, scopes, loaded, known, failed: outage } = useMembership()
  // Read here, so refreshing the sets renders only what shows this sticker.
  const setsQuery = useSets()
  const rules = useCollections(passive)
  const members = useScopes(passive)
  const lookups = [useSets(passive), rules, members]
  const current = lookups.every(isCurrent)
  const latest = useMemo(() => {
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
    return { stickerId: sticker.id, ownSets, rows }
  }, [sticker.id, collections, sets, scopes])
  // Each lookup refreshes and fails on its own, so a new exclusion can arrive while the sticker is
  // still listed as a member. The last answer in which they agreed then stays until they do again.
  // A member without a rule was added after the rules were read. If they are newer, its rule ended.
  // Only a collection can end one, because no sticker ever leaves a set.
  const rulesNewer = rules.dataUpdatedAt > members.dataUpdatedAt
  const agreed = latest.rows.every(({ member, reason }) => {
    if (reason === undefined) return !rulesNewer
    return member === (reason !== 'exclude')
  })
  const [last, setLast] = useState<typeof latest>()
  let shown = last
  if (shown?.stickerId !== sticker.id) shown = undefined
  // Half a refresh can seem to agree, so rows already shown stay until the rest arrives.
  const idle = lookups.every(({ fetchStatus }) => fetchStatus === 'idle')
  if (loaded && agreed && last !== latest && (idle || !shown?.rows.length)) setLast(latest)
  const rows = shown?.rows ?? []
  // The sets come from one lookup, which cannot contradict itself.
  const { ownSets } = latest
  // The lookups that did not fail can be older than a change that the others then bring.
  const refetch = () => Promise.all(lookups.map((lookup) => lookup.refetch()))
  let failed = outage && { ...outage, refetch }
  if (!agreed && current)
    failed ??= {
      error: new Error('Collection membership changed while loading.'),
      isFetching: false,
      refetch,
    }
  // "None" can be older than what it leaves out, such as a sticker imported a moment ago. So it
  // counts once every lookup was up to date and named the same collections while this sticker was
  // open, and then stays through any refresh. Every import puts its stickers in a set, so for one in
  // no set the sets load again.
  const [checked, setChecked] = useState<string>()
  const setsCurrent = isCurrent(setsQuery)
  const setsKnown = loaded && (ownSets.length > 0 || setsCurrent || checked === sticker.id)
  if (known && current && setsKnown && checked !== sticker.id) setChecked(sticker.id)
  // The scopes can also name a collection that the catalog does not list yet.
  const none = checked === sticker.id && !inAnyCollection(sticker.id, scopes)
  const rowsKnown = loaded && shown !== undefined && (rows.length > 0 || none)
  // The collections whose effective scope holds the sticker, as the API last answered. This,
  // not the rows' reasons, is whose search a publication reaches.
  const effective = collections.filter((collection) => scopes.get(collection.id)?.has(sticker.id))
  return { ownSets, setsKnown, rows, rowsKnown, effective, known, failed }
}
