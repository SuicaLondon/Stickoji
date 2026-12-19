import { expect, it } from 'vitest'
import { collection, sticker, stickerSet } from '../../testing/fixtures'
import { libraryGroups, visibleGroups, type CollectionGroup } from './library-groups'
import { collectionFilter } from './sticker-filter'

const [a, b, c, d, e] = ['a', 'b', 'c', 'd', 'e'].map((id) => sticker(id))
const stickers = [e, d, c, b, a]
const cats = stickerSet('cats', ['a', 'b'], 'Cats')
const dogs = stickerSet('dogs', ['c', 'b'], 'Dogs')
const daily = collection('daily', { name: 'Daily', sets: ['dogs'] })
const weather = collection('weather', { name: 'Weather' })
const scopes = new Map([
  ['daily', new Set(['b', 'c', 'e'])],
  ['weather', new Set<string>()],
])

const groups = libraryGroups({
  stickers,
  collections: [daily, weather],
  sets: [cats, dogs],
  scopes,
})

// Page key, then each set group as "set: sticker ids".
const outline = (pages: CollectionGroup[]) =>
  pages.map((page) => [
    page.key,
    page.sets.map((group) => `${group.key}: ${group.stickers.map((item) => item.id).join(' ')}`),
  ])

it('groups by collection, then sticker set, then sticker', () => {
  expect(outline(groups)).toEqual([
    // The followed set claims b, which is also in Cats, and keeps its own order.
    ['daily', ['dogs: c b', 'independent: e']],
    ['weather', []],
    ['unassigned', ['cats: a', 'independent: d']],
  ])
  expect(groups.map((group) => group.stickers.length)).toEqual([3, 0, 2])
})

it('repeats a sticker on every collection page that contains it', () => {
  const both = libraryGroups({
    stickers,
    collections: [daily, weather],
    sets: [cats, dogs],
    scopes: new Map([
      ['daily', new Set(['a'])],
      ['weather', new Set(['a'])],
    ]),
  })
  expect(outline(both).slice(0, 2)).toEqual([
    ['daily', ['cats: a']],
    ['weather', ['cats: a']],
  ])
})

it('shows empty collections only when nothing is filtered', () => {
  const keys = (pages: CollectionGroup[]) => pages.map((page) => page.key)
  expect(keys(visibleGroups(groups, 'all', ''))).toEqual(['daily', 'weather', 'unassigned'])
  expect(keys(visibleGroups(groups, 'all', 'cat'))).toEqual(['daily', 'unassigned'])
  expect(keys(visibleGroups(groups, 'pending', ''))).toEqual(['daily', 'unassigned'])
  expect(keys(visibleGroups(groups, collectionFilter(weather), ''))).toEqual(['weather'])
})
