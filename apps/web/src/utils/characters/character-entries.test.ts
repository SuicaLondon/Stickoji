import { expect, it } from 'vitest'
import { binding, character, collection, sticker, stickerSet } from '../../testing/fixtures'
import { characterEntries } from './character-entries'

const stickers = ['a', 'b', 'c', 'd'].map((id) => sticker(id))
const sets = [stickerSet('first', ['a', 'b']), stickerSet('second', ['b', 'c'])]
const collections = [collection('daily'), collection('work')]

const entryOf = (fields: Parameters<typeof character>[1], bindings = [binding('mochi', 'a')]) =>
  characterEntries({
    characters: [character('mochi', fields)],
    bindings,
    stickers,
    sets,
    collections,
  })[0]

const ids = (list: { sticker: { id: string } }[]) => list.map((item) => item.sticker.id)

it('stands for a character by its avatar, then its first reference, then its first sticker', () => {
  expect(entryOf({ avatarStickerId: 'c', referenceStickerIds: ['b'] }).photo?.id).toBe('c')
  expect(entryOf({ referenceStickerIds: ['b', 'd'] }).photo?.id).toBe('b')
  expect(entryOf({}, [binding('mochi', 'd', { inferred: true })]).photo?.id).toBe('d')
  expect(entryOf({}, []).photo).toBeUndefined()
})

it('splits linked stickers from exclusions in library order', () => {
  const entry = entryOf({}, [
    binding('mochi', 'c', { inferred: true }),
    binding('mochi', 'a', { manual: 'include' }),
    binding('mochi', 'b', { inferred: true, manual: 'exclude' }),
    binding('mochi', 'd', { manual: null, inferred: false }),
    binding('other', 'd', { inferred: true }),
  ])
  expect(ids(entry.linked)).toEqual(['a', 'c'])
  expect(ids(entry.excluded)).toEqual(['b'])
})

it('derives sticker sets from linked stickers and counts every set that holds one', () => {
  const entry = entryOf({}, [
    binding('mochi', 'b', { inferred: true }),
    binding('mochi', 'd', { manual: 'include' }),
  ])
  expect(entry.sets.map((group) => [group.key, ids(group.appearances)])).toEqual([
    ['first', ['b']],
    ['independent', ['d']],
  ])
  expect(entry.setCount).toBe(2)
})

it('resolves collections and skips IDs that no longer exist', () => {
  const entry = entryOf({ collectionIds: ['work', 'gone'], referenceStickerIds: ['gone', 'a'] })
  expect(entry.collections.map((item) => item.id)).toEqual(['work'])
  expect(entry.references.map((item) => item.id)).toEqual(['a'])
})
