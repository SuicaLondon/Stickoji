import { expect, it } from 'vitest'
import { binding, character } from '../../testing/fixtures'
import type { CharacterEntry } from './character-entries'
import {
  addableCharacters,
  identityState,
  removalMode,
  stickerIdentities,
} from './sticker-identities'

const entry = (id: string) => ({ character: character(id) }) as CharacterEntry
const entries = ['mochi', 'pip', 'tofu', 'yuzu'].map(entry)

it('names who decided that a character is on a sticker', () => {
  expect(identityState(binding('c', 's', { inferred: true }))).toBe('inferred')
  expect(identityState(binding('c', 's', { manual: 'include' }))).toBe('included')
  expect(identityState(binding('c', 's', { manual: 'include', inferred: true }))).toBe('confirmed')
  expect(identityState(binding('c', 's', { manual: 'exclude', inferred: true }))).toBe('excluded')
})

it('lists linked characters before exclusions and leaves the rest to add', () => {
  const rows = stickerIdentities('s1', entries, [
    binding('tofu', 's1', { manual: 'exclude', inferred: true }),
    binding('mochi', 's1', { inferred: true }),
    binding('pip', 's2', { manual: 'include' }),
    binding('gone', 's1', { manual: 'include' }),
  ])
  expect(rows.map((row) => [row.entry.character.id, row.state])).toEqual([
    ['mochi', 'inferred'],
    ['tofu', 'excluded'],
  ])
  expect(addableCharacters(entries, rows).map((item) => item.character.id)).toEqual(['pip', 'yuzu'])
})

it('excludes an AI match but only drops a decision of your own', () => {
  expect(removalMode({ inferred: true })).toBe('exclude')
  expect(removalMode({ inferred: false })).toBe('inherit')
})
