import { expect, it } from 'vitest'
import type { Collection } from '../../types/api'
import { collection, sticker, stickerSet } from '../../testing/fixtures'
import { collectionPages } from './collection-pages'

const stickers = ['a', 'b', 'c', 'd'].map((id) => sticker(id))
const cats = stickerSet('cats', ['a', 'b'], 'Cats')
const dogs = stickerSet('dogs', ['c'], 'Dogs')

const pages = (list: [Collection, string[]][]) =>
  collectionPages({
    collections: list.map(([item]) => item),
    sets: [cats, dogs],
    stickers,
    scopes: new Map(list.map(([item, members]) => [item.id, new Set(members)])),
  })
const covers = (list: [Collection, string[]][]) => pages(list).map((page) => page.cover?.id)

it('counts the sets and stickers a collection draws from', () => {
  const picks = collection('picks', {
    sets: ['cats'],
    overrides: [{ stickerId: 'd', mode: 'include' }],
  })
  const [page] = pages([[picks, ['a', 'b', 'd']]])
  // The independent sticker belongs to no set.
  expect(page).toMatchObject({ sets: 1, stickers: 3 })
})

it('covers a collection with its first member, skipping excluded stickers', () => {
  const noCat = collection('no-cat', {
    sets: ['cats'],
    overrides: [{ stickerId: 'a', mode: 'exclude' }],
  })
  expect(covers([[noCat, ['b']]])).toEqual(['b'])
})

it('gives collections that share a set different covers while it can', () => {
  const follow = (id: string) => collection(id, { sets: ['cats'] })
  const members = ['a', 'b']
  expect(
    covers([
      [follow('one'), members],
      [follow('two'), members],
      [follow('three'), members],
    ]),
  ).toEqual(['a', 'b', 'a'])
})

it('leaves an empty collection without a cover', () => {
  expect(covers([[collection('empty'), []]])).toEqual([undefined])
})
