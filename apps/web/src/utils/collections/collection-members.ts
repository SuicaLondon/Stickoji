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

// Every sticker set in API order, then the independent stickers, each with every sticker it
// holds. The order never depends on membership, so a tile stays in place when its rule changes.
export function collectionGroups(
  collection: Collection,
  { collections, sets, stickers, scopes }: Catalog,
): MemberGroup[] {
  const byId = new Map(stickers.map((sticker) => [sticker.id, sticker]))
  const members = scopes.get(collection.id)
  const modes = new Map(collection.overrides.map(({ stickerId, mode }) => [stickerId, mode]))
  const inherited = new Set(
    sets.filter((set) => collection.sets.includes(set.id)).flatMap((set) => set.stickers),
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
  const othersWith = (tiles: MemberTile[]) =>
    collections
      .filter(({ id }) => {
        if (id === collection.id) return false
        return tiles.some((tile) => tile.state !== 'out' && scopes.get(id)?.has(tile.sticker.id))
      })
      .map(({ name }) => name)
  const group = (key: string, set: StickerSet | undefined, own: Sticker[]): MemberGroup => {
    const followed = set !== undefined && collection.sets.includes(set.id)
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

  const inSet = new Set(sets.flatMap((set) => set.stickers))
  const groups = sets.map((set) =>
    group(
      set.id,
      set,
      set.stickers.flatMap((id) => byId.get(id) ?? []),
    ),
  )
  groups.push(
    group(
      'independent',
      undefined,
      stickers.filter((sticker) => !inSet.has(sticker.id)),
    ),
  )
  return groups.filter((item) => item.tiles.length > 0)
}
