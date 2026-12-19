import { expect, it } from 'vitest'
import { binding, character, sticker } from '../../testing/fixtures'
import { characterEntries } from '../characters/character-entries'
import { charactersOn } from './group-characters'

const stickers = ['a', 'b', 'c', 'd'].map((id) => sticker(id))
const entries = characterEntries({
  // The API lists characters by name.
  characters: [character('bao'), character('kiki'), character('mochi'), character('pip')],
  bindings: [
    binding('bao', 'a', { inferred: true }),
    binding('kiki', 'a', { inferred: true }),
    binding('kiki', 'b', { manual: 'include' }),
    binding('mochi', 'b', { inferred: true, manual: 'exclude' }),
    binding('mochi', 'c', { inferred: true }),
    binding('pip', 'd', { inferred: true }),
  ],
  stickers,
  sets: [],
  collections: [],
})

// The characters on these stickers, as [id, count] pairs.
const on = (ids: string[]) =>
  charactersOn(
    entries,
    stickers.filter((item) => ids.includes(item.id)),
  ).map(({ entry, count }) => [entry.character.id, count])

it('lists the characters on the stickers with how many each is on, the most frequent first', () => {
  expect(on(['a', 'b', 'c'])).toEqual([
    ['kiki', 2],
    ['bao', 1],
    ['mochi', 1],
  ])
})

it('counts only the stickers given, so it follows what the library shows', () => {
  expect(on(['a'])).toEqual([
    ['bao', 1],
    ['kiki', 1],
  ])
  expect(on(['d'])).toEqual([['pip', 1]])
})

it('leaves out a character excluded from a sticker, an AI match included', () => {
  expect(on(['b'])).toEqual([['kiki', 1]])
})

it('lists nobody without stickers or characters', () => {
  expect(on([])).toEqual([])
  expect(charactersOn([], stickers)).toEqual([])
})
