import { expect, it } from 'vitest'
import { analysis, sticker, stickerSet } from '../../testing/fixtures'
import type { FilterContext } from '../library/sticker-filter'
import { choiceGroups, choose, openFilter } from './sticker-choice'

const stickers = ['a', 'b', 'c'].map((id) => sticker(id, { digest: `${id}${id}${id}000` }))
const sets = [stickerSet('cats', ['a', 'b'])]
const context: FilterContext = {
  scopes: new Map([['daily', new Set(['b', 'c'])]]),
  analyses: new Map([['b', analysis({ description: 'A cat waves' })]]),
}
const groups = (filter: Partial<typeof openFilter>) =>
  choiceGroups(stickers, sets, { ...openFilter, ...filter }, context).map((group) => [
    group.key,
    group.stickers.map((item) => item.id),
  ])

it('groups the library by set and narrows it by text, collection and set', () => {
  expect(groups({})).toEqual([
    ['cats', ['a', 'b']],
    ['independent', ['c']],
  ])
  expect(groups({ text: 'waves' })).toEqual([['cats', ['b']]])
  expect(groups({ collectionId: 'daily' })).toEqual([
    ['cats', ['b']],
    ['independent', ['c']],
  ])
  expect(groups({ setId: 'cats', collectionId: 'daily' })).toEqual([['cats', ['b']]])
})

it('replaces a single choice and stops a full one from growing', () => {
  expect(choose(['a'], 'b', 1)).toEqual(['b'])
  expect(choose(['a'], 'a', 1)).toEqual([])
  expect(choose(['a', 'b'], 'c', 2)).toEqual(['a', 'b'])
  expect(choose(['a', 'b'], 'a', 2)).toEqual(['b'])
  expect(choose(['a'], 'c', 8)).toEqual(['a', 'c'])
})
