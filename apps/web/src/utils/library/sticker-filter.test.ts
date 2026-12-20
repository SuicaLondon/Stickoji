import { expect, it } from 'vitest'
import { analysis, collection, sticker } from '../../testing/fixtures'
import {
  collectionFilter,
  countInFilter,
  filterStickers,
  type FilterContext,
} from './sticker-filter'

const cat = sticker('cat', { digest: 'aaa111', active_revision: 'r1', manual_tags: ['耍廢'] })
const dog = sticker('dog', { digest: 'bbb222' })
const bird = sticker('bird', { digest: 'ccc333' })
const owl = sticker('owl', { digest: 'ddd444' })
const stickers = [cat, dog, bird, owl]
const daily = collection('daily')
const context: FilterContext = {
  scopes: new Map([
    ['daily', new Set(['cat', 'dog'])],
    ['empty', new Set<string>()],
  ]),
  analyses: new Map([['cat', analysis({ text: 'ごろごろ', description: 'A cat rolls over' })]]),
}

const ids = (list: { id: string }[]) => list.map((item) => item.id)

it('keeps stickers outside every collection, awaiting analysis or in one collection', () => {
  expect(ids(filterStickers(stickers, 'unassigned', '', context))).toEqual(['bird', 'owl'])
  expect(ids(filterStickers(stickers, 'pending', '', context))).toEqual(['dog', 'bird', 'owl'])
  expect(ids(filterStickers(stickers, collectionFilter(daily), '', context))).toEqual([
    'cat',
    'dog',
  ])
  expect(filterStickers(stickers, 'collection:missing', '', context)).toEqual([])
})

it('matches text against code, lettering, description and manual tags', () => {
  expect(ids(filterStickers(stickers, 'all', 'bbb2', context))).toEqual(['dog'])
  expect(ids(filterStickers(stickers, 'all', 'ごろ', context))).toEqual(['cat'])
  expect(ids(filterStickers(stickers, 'all', '  ROLLS ', context))).toEqual(['cat'])
  expect(ids(filterStickers(stickers, 'all', '耍廢', context))).toEqual(['cat'])
  expect(filterStickers(stickers, 'all', 'nothing', context)).toEqual([])
})

it('counts a filter without the text query', () => {
  expect(countInFilter(stickers, 'all', context)).toBe(4)
  expect(countInFilter(stickers, 'unassigned', context)).toBe(2)
  expect(countInFilter(stickers, collectionFilter(daily), context)).toBe(2)
  expect(countInFilter(stickers, 'collection:empty', context)).toBe(0)
})

it('keeps stickers with unresolved character subjects', () => {
  const unidentified = { ...context, unidentified: new Set(['dog', 'owl']) }
  expect(ids(filterStickers(stickers, 'unidentified', '', unidentified))).toEqual(['dog', 'owl'])
  expect(countInFilter(stickers, 'unidentified', unidentified)).toBe(2)
  expect(filterStickers(stickers, 'unidentified', '', context)).toEqual([])
})

// Searchable text is cached per sticker, so a new analysis must replace it.
it('matches a sticker against its newest analysis', () => {
  const before = { ...context, analyses: new Map() }
  expect(ids(filterStickers(stickers, 'all', 'rolls', before))).toEqual([])
  expect(ids(filterStickers(stickers, 'all', 'rolls', context))).toEqual(['cat'])
  expect(ids(filterStickers(stickers, 'all', 'rolls', before))).toEqual([])
})
