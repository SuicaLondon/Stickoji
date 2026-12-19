import { expect, it } from 'vitest'
import { matchCharacters } from './characters.js'

const catalog = [
  { id: 'a', name: 'Pen', aliases: ['Penny', 'P.', 'Birdie'], species: 'penguin' },
  {
    id: 'b',
    name: 'Pen-chan',
    aliases: ['Little Bird', 'Birdie', 'ぺんちゃん'],
    species: 'penguin',
  },
]

it('matches full names before shorter ones and handles multilingual adjacency', () => {
  expect(matchCharacters(catalog, 'ＰＥＮ-chan sleep')).toMatchObject({ ids: ['b'], rest: 'sleep' })
  expect(matchCharacters(catalog, 'Pen-chan睡覺')).toMatchObject({ ids: ['b'], rest: '睡覺' })
  expect(matchCharacters(catalog, 'ぺんちゃん昼寝')).toMatchObject({ ids: ['b'], rest: '昼寝' })
  expect(matchCharacters(catalog, 'P. and Little  Bird').ids.sort()).toEqual(['a', 'b'])
  expect(matchCharacters(catalog, 'Birdie').ambiguous).toBe(true)
})
it('does not treat species, partial words or regular expression syntax as names', () => {
  for (const query of ['penguin', 'pencil', 'open', 'Pz'])
    expect(matchCharacters(catalog, query).ids).toEqual([])
})

it('uses named appearances only for a selected owner and groups costumes for cosplay', () => {
  const profiles = [
    {
      ...catalog[0],
      variants: [
        { id: 'v1', name: 'Tabby suit', aliases: ['tabby'], costume: true },
        { id: 'v2', name: 'Horse suit', aliases: [], costume: true },
        { id: 'v3', name: 'Winter', aliases: [], costume: false },
      ],
    },
  ]
  expect(matchCharacters(profiles, 'tabby').variants).toEqual([])
  expect(matchCharacters(profiles, 'tabby', ['a'])).toMatchObject({
    variants: [{ characterId: 'a', ids: ['v1'] }],
    rest: '',
  })
  expect(matchCharacters(profiles, 'Penny cosplay').variants).toEqual([
    { characterId: 'a', ids: ['v1', 'v2'] },
  ])
  expect(matchCharacters(profiles, 'Penny tabby sleep').rest).toBe('sleep')
})
