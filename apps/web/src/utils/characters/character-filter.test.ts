import { expect, it } from 'vitest'
import { character } from '../../testing/fixtures'
import type { CharacterEntry } from './character-entries'
import { collectionOnly, countInFilter, filterCharacters } from './character-filter'

const entry = (id: string, fields: Parameters<typeof character>[1]) =>
  ({ character: character(id, fields) }) as CharacterEntry
const entries = [
  entry('mochi', { name: 'Mochi', aliases: ['もち', 'Mochi-chan'], species: 'Cat' }),
  entry('tofu', { name: 'Tofu', species: 'Penguin', collectionIds: ['daily'] }),
  entry('pip', { name: 'Pip', referenceStickerIds: ['s1'], collectionIds: ['daily', 'work'] }),
]
const names = (list: CharacterEntry[]) => list.map((item) => item.character.name)

it('searches names, aliases and species regardless of case and width', () => {
  expect(names(filterCharacters(entries, 'all', '  ｍｏｃｈｉ '))).toEqual(['Mochi'])
  expect(names(filterCharacters(entries, 'all', 'もち'))).toEqual(['Mochi'])
  expect(names(filterCharacters(entries, 'all', 'PENGUIN'))).toEqual(['Tofu'])
  expect(filterCharacters(entries, 'all', 'nobody')).toEqual([])
})

it('filters by collection, missing collections and missing references', () => {
  expect(names(filterCharacters(entries, 'uncollected', ''))).toEqual(['Mochi'])
  expect(names(filterCharacters(entries, 'unreferenced', ''))).toEqual(['Mochi', 'Tofu'])
  expect(names(filterCharacters(entries, collectionOnly({ id: 'daily' }), ''))).toEqual([
    'Tofu',
    'Pip',
  ])
  expect(countInFilter(entries, collectionOnly({ id: 'work' }))).toBe(1)
})
