import type { Collection, Sticker, StickerSet } from '../../types/api'
import type { Catalog } from './scopes'

// How a sticker relates to the collection: a member through a followed set, a member by direct
// inclusion, excluded here, or not included at all.
export type MemberState = 'set' | 'direct' | 'excluded' | 'out'

// The sticker's own rule in a collection. Without one it inherits the sets the collection follows.
export type MembershipMode = 'include' | 'exclude' | 'inherit'

export type MemberTile = {
  sticker: Sticker
  state: MemberState
  // A followed set contains the sticker, so it belongs here unless it is excluded.
  inherited: boolean
}

// One sticker set with every sticker it holds, or the independent stickers that belong to no set.
export type MemberGroup = {
  key: string
  set: StickerSet | undefined
  // The first sticker, which stands for the group wherever it is listed.
  photo: Sticker
  followed: boolean
  tiles: MemberTile[]
  // Tiles that are effective members of this collection.
  members: number
  // Shown on the collection's own page: followed, or holding a sticker included on its own.
  listed: boolean
  // Other collections that contain a sticker the collection includes or excludes here.
  others: string[]
}

export const isMember = ({ state }: Pick<MemberTile, 'state'>) =>
  state === 'set' || state === 'direct'

// The rule that takes a member out or brings another sticker in. It drops the sticker's own rule
// where the followed sets already give that result, so no needless rule is left behind.
export function flippedMode(tile: Pick<MemberTile, 'state' | 'inherited'>): MembershipMode {
  if (isMember(tile)) {
    if (tile.inherited) return 'exclude'
    return 'inherit'
  }
  if (tile.inherited) return 'inherit'
  return 'include'
}

// Lookups shared by every collection of one catalog, built once instead of per collection.
export type CatalogIndex = {
  byId: Map<string, Sticker>
  // Stickers that belong to no set, in catalog order.
  independent: Sticker[]
  // The IDs of the collections that contain each sticker.
  containing: Map<string, string[]>
}

export function indexCatalog({ sets, stickers, scopes }: Catalog): CatalogIndex {
  const inSet = new Set(sets.flatMap((set) => set.stickers))
  const containing = new Map<string, string[]>()
  for (const [collectionId, members] of scopes) {
    for (const id of members) {
      const list = containing.get(id)
      if (list) list.push(collectionId)
      else containing.set(id, [collectionId])
    }
  }
  return {
    byId: new Map(stickers.map((sticker) => [sticker.id, sticker])),
    independent: stickers.filter((sticker) => !inSet.has(sticker.id)),
    containing,
  }
}

// Every sticker set in API order, then the independent stickers, each with every sticker it
// holds. The order never depends on membership, so a tile stays in place when its rule changes.
export function collectionGroups(
  collection: Collection,
  catalog: Catalog,
  { byId, independent, containing }: CatalogIndex = indexCatalog(catalog),
): MemberGroup[] {
  const { collections, sets, scopes } = catalog
  const members = scopes.get(collection.id)
  const modes = new Map(collection.overrides.map(({ stickerId, mode }) => [stickerId, mode]))
  const followedSets = new Set(collection.sets)
  const inherited = new Set(
    sets.filter((set) => followedSets.has(set.id)).flatMap((set) => set.stickers),
  )
  const stateOf = (id: string): MemberState => {
    const mode = modes.get(id)
    if (members?.has(id)) {
      if (mode === 'include') return 'direct'
      return 'set'
    }
    if (mode === 'exclude') return 'excluded'
    return 'out'
  }
  const othersWith = (tiles: MemberTile[]) => {
    const others = new Set<string>()
    for (const tile of tiles) {
      if (tile.state === 'out') continue
      for (const id of containing.get(tile.sticker.id) ?? []) others.add(id)
    }
    others.delete(collection.id)
    return collections.filter(({ id }) => others.has(id)).map(({ name }) => name)
  }
  const group = (key: string, set: StickerSet | undefined, own: Sticker[]): MemberGroup => {
    const followed = set !== undefined && followedSets.has(set.id)
    const tiles = own.map((sticker) => ({
      sticker,
      state: stateOf(sticker.id),
      inherited: inherited.has(sticker.id),
    }))
    return {
      key,
      set,
      photo: own[0],
      followed,
      tiles,
      members: tiles.filter(isMember).length,
      listed: followed || tiles.some((tile) => tile.state === 'direct'),
      others: othersWith(tiles),
    }
  }

  const groups = sets.map((set) =>
    group(
      set.id,
      set,
      set.stickers.flatMap((id) => byId.get(id) ?? []),
    ),
  )
  groups.push(group('independent', undefined, independent))
  return groups.filter((item) => item.tiles.length > 0)
}

// The members a collection's own page lists, in page order, and how many sticker sets list them.
// The same as reading the listed groups of `collectionGroups`, without building every tile.
export function listedMembers(
  collection: Collection,
  { sets, scopes }: Catalog,
  { byId, independent }: CatalogIndex,
) {
  const members = scopes.get(collection.id)
  const followedSets = new Set(collection.sets)
  const direct = new Set(
    collection.overrides
      .filter(({ stickerId, mode }) => mode === 'include' && members?.has(stickerId))
      .map(({ stickerId }) => stickerId),
  )
  const listed: Sticker[] = []
  let setCount = 0
  const add = (own: Sticker[], followed: boolean) => {
    if (own.length === 0) return
    if (!followed && !own.some((sticker) => direct.has(sticker.id))) return
    listed.push(...own.filter((sticker) => members?.has(sticker.id)))
    return true
  }
  for (const set of sets) {
    const own = set.stickers.flatMap((id) => byId.get(id) ?? [])
    if (add(own, followedSets.has(set.id))) setCount += 1
  }
  add(independent, false)
  return { members: listed, sets: setCount }
}
