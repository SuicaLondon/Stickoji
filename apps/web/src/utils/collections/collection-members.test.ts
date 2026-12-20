import { expect, it } from 'vitest'
import { collection, sticker, stickerSet } from '../../testing/fixtures'
import {
  collectionGroups,
  flippedMode,
  indexCatalog,
  isMember,
  listedMembers,
  type MemberGroup,
} from './collection-members'
import type { Catalog } from './scopes'

const stickers = [sticker('a'), sticker('b'), sticker('c'), sticker('d'), sticker('e')]
const cats = stickerSet('cats', ['b', 'a'], 'Cats')
const dogs = stickerSet('dogs', ['c'], 'Dogs')
const frogs = stickerSet('frogs', ['d'], 'Frogs')
const empty = stickerSet('empty', [], 'Empty')
const daily = collection('daily', {
  sets: ['cats'],
  overrides: [
    { stickerId: 'b', mode: 'exclude' },
    { stickerId: 'c', mode: 'include' },
  ],
})
const other = collection('other', { name: 'Other', sets: ['cats'] })
const unrelated = collection('unrelated', { name: 'Unrelated', sets: ['frogs'] })

const catalog: Catalog = {
  collections: [daily, other, unrelated],
  sets: [cats, dogs, empty, frogs],
  stickers,
  scopes: new Map([
    ['daily', new Set(['a', 'c'])],
    ['other', new Set(['a', 'b'])],
    ['unrelated', new Set(['d'])],
  ]),
}
const groups = collectionGroups(daily, catalog)

// Group key with each tile as "sticker:state".
const outline = (list: MemberGroup[]) =>
  list.map((group) => [
    group.key,
    group.tiles.map((tile) => `${tile.sticker.id}:${tile.state}`).join(' '),
  ])

it('lists every set with all of its stickers in set order, then the independent stickers', () => {
  expect(outline(groups)).toEqual([
    ['cats', 'b:excluded a:set'],
    ['dogs', 'c:direct'],
    ['frogs', 'd:out'],
    ['independent', 'e:out'],
  ])
})

it('counts members and lists only the groups the collection draws from', () => {
  expect(
    groups.map(({ key, followed, members, listed }) => [key, followed, members, listed]),
  ).toEqual([
    ['cats', true, 1, true],
    ['dogs', false, 1, true],
    ['frogs', false, 0, false],
    ['independent', false, 0, false],
  ])
})

it('previews each group with its first sticker, whatever its membership', () => {
  expect(groups.map((group) => group.photo.id)).toEqual(['b', 'c', 'd', 'e'])
})

it('names the other collections that share a sticker chosen or excluded here', () => {
  expect(groups.map((group) => group.others)).toEqual([['Other'], [], [], []])
})

// An exclusion can outlive the follow it belonged to.
it('leaves a set off the page once only an exclusion is left', () => {
  const left = collection('left', { overrides: [{ stickerId: 'b', mode: 'exclude' }] })
  const [first] = collectionGroups(left, { ...catalog, collections: [left] })
  expect(first).toMatchObject({ key: 'cats', members: 0, listed: false })
  expect(first?.tiles[0]?.state).toBe('excluded')
})

it('skips set entries that are missing from the sticker list', () => {
  expect(collectionGroups(daily, { ...catalog, stickers: [] })).toEqual([])
})

it('flips a membership with the smallest rule', () => {
  // Out through an exclusion while a followed set holds it, otherwise by dropping its own rule.
  expect(flippedMode({ state: 'set', inherited: true })).toBe('exclude')
  expect(flippedMode({ state: 'direct', inherited: false })).toBe('inherit')
  // Picked on its own before its set was followed: dropping the pick alone would keep it in.
  expect(flippedMode({ state: 'direct', inherited: true })).toBe('exclude')
  // Back in by dropping the exclusion, or by a pick of its own.
  expect(flippedMode({ state: 'excluded', inherited: true })).toBe('inherit')
  expect(flippedMode({ state: 'excluded', inherited: false })).toBe('include')
  expect(flippedMode({ state: 'out', inherited: false })).toBe('include')
})

// The collection pages read covers and set counts without building every tile.
it('lists the same members as the listed groups, for every collection', () => {
  const index = indexCatalog(catalog)
  for (const item of catalog.collections) {
    const listed = collectionGroups(item, catalog, index).filter((group) => group.listed)
    expect(listedMembers(item, catalog, index)).toEqual({
      members: listed.flatMap((group) => group.tiles.filter(isMember).map((tile) => tile.sticker)),
      sets: listed.filter((group) => group.set).length,
    })
  }
})

// A sticker in two collections stays visible in the one that does not exclude it.
it('keeps a shared sticker in the collection that did not exclude it', () => {
  const index = indexCatalog(catalog)
  const ids = (item: typeof daily) =>
    listedMembers(item, catalog, index).members.map((member) => member.id)
  expect(ids(daily)).toEqual(['a', 'c'])
  expect(ids(other)).toEqual(['b', 'a'])
  expect(index.containing.get('a')).toEqual(['daily', 'other'])
})
