import { describe, expect, it } from 'vitest'
import { binding, character, sticker } from '../../testing/fixtures'
import type { Character, CharacterBinding } from '../../types/api'
import { characterEntries } from '../characters/character-entries'
import { castKey, chosenCharacters, scopedCharacters, stickersWithAll } from './character-scope'

const entries = characterEntries({
  characters: [character('mochi'), character('tofu'), character('pip')],
  bindings: [
    binding('mochi', 'a', { inferred: true }),
    binding('mochi', 'b', { manual: 'include' }),
    binding('tofu', 'b', { inferred: true }),
    binding('tofu', 'c', { inferred: true, manual: 'exclude' }),
    binding('pip', 'z', { inferred: true }),
  ],
  stickers: ['a', 'b', 'c', 'z'].map((id) => sticker(id)),
  sets: [],
  collections: [],
})
const scope = new Set(['a', 'b', 'c'])

it('offers only characters on stickers in the scope, with their counts', () => {
  expect(
    scopedCharacters(entries, scope).map((item) => [item.entry.character.id, item.count]),
  ).toEqual([
    ['mochi', 2],
    ['tofu', 1],
  ])
})

it('requires every chosen character on a result', () => {
  expect(stickersWithAll(entries, ['mochi'], scope)).toEqual(['a', 'b'])
  expect(stickersWithAll(entries, ['mochi', 'tofu'], scope)).toEqual(['b'])
  expect(stickersWithAll(entries, ['pip'], scope)).toEqual([])
})

it('drops chosen characters the scope can no longer satisfy once it is known', () => {
  const available = scopedCharacters(entries, scope)
  expect(chosenCharacters(['pip', 'mochi'], available, true)).toEqual(['mochi'])
  expect(chosenCharacters(['pip', 'mochi'], available, false)).toEqual(['pip', 'mochi'])
})

describe('the cast key', () => {
  const pudding = character('mochi', { name: 'Mochi', aliases: ['Pudding', 'Mo'] })
  const links = [
    binding('mochi', 'a', { inferred: true }),
    binding('mochi', 'b', { manual: 'include' }),
    binding('tofu', 'b', { inferred: true }),
    binding('pip', 'z', { inferred: true }),
  ]
  const castOf = (characters: Character[], bindings: CharacterBinding[], ids = ['a', 'b', 'z']) =>
    castKey(
      characterEntries({
        characters,
        bindings,
        stickers: ids.map((id) => sticker(id)),
        sets: [],
        collections: [],
      }),
      ['a', 'b', 'c'],
    )
  const cast = castOf([pudding, character('tofu'), character('pip')], links)

  it('stays unknown until the profiles load, and the scope too when there are profiles', () => {
    expect(castKey(undefined, ['a'])).toBeUndefined()
    expect(castKey(entries, undefined)).toBeUndefined()
    expect(castKey([], undefined)).toBe('')
    expect(castKey(entries, [])).toBeDefined()
  })

  it('keeps its key when a refetch returns the same characters in another order', () => {
    const reordered = { ...pudding, aliases: ['Mo', 'Pudding'] }
    const same = castOf([character('pip'), character('tofu'), reordered], links.toReversed(), [
      'z',
      'b',
      'a',
    ])
    expect(same).toBe(cast)
  })

  // With no character chosen, a query can still name one, so these change what search finds.
  it('changes with a name, an alias, a species or a sticker in the scope', () => {
    const others = [character('tofu'), character('pip')]
    const excluded = [
      binding('mochi', 'a', { inferred: true, manual: 'exclude' }),
      ...links.slice(1),
    ]
    expect(castOf([pudding, ...others], excluded)).not.toBe(cast)
    expect(castOf([{ ...pudding, aliases: ['Pudding'] }, ...others], links)).not.toBe(cast)
    expect(castOf([{ ...pudding, name: 'Mochi Two' }, ...others], links)).not.toBe(cast)
    expect(castOf([{ ...pudding, species: 'Cat' }, ...others], links)).not.toBe(cast)
    const library = ['a', 'b', 'c', 'z']
    expect(castOf([pudding, ...others], links, library)).toBe(cast)
    const withKiki = [pudding, ...others, character('kiki')]
    const kiki = binding('kiki', 'c', { manual: 'include' })
    expect(castOf(withKiki, [...links, kiki], library)).not.toBe(castOf(withKiki, links, library))
  })

  // Search reads the names of every profile: a name the query mentions that two profiles share
  // leaves it nothing to find, and a name no profile has any longer stops narrowing it.
  it('changes with the names of any profile, also one with no sticker in the scope', () => {
    const tofu = character('tofu')
    const pip = character('pip')
    expect(castOf([pudding, tofu, { ...pip, aliases: ['Pudding'] }], links)).not.toBe(cast)
    expect(castOf([pudding, tofu, { ...pip, name: 'Pipkin' }], links)).not.toBe(cast)
    const bao = character('bao', { aliases: ['Pudding'] })
    expect(castOf([pudding, tofu, pip, bao], links)).not.toBe(cast)
    expect(castOf([pudding, tofu], links.slice(0, 3))).not.toBe(cast)
  })

  it('reads only the names of a profile with no sticker in the scope', () => {
    const bird = { ...character('pip'), species: 'Bird' }
    expect(castOf([pudding, character('tofu'), bird], links)).toBe(cast)
    const moved = [...links.slice(0, 3), binding('pip', 'y', { inferred: true })]
    expect(castOf([pudding, character('tofu'), character('pip')], moved, ['a', 'b', 'y'])).toBe(
      cast,
    )
  })

  it('leaves out what search does not read', () => {
    const confirmed = [
      binding('mochi', 'a', { inferred: true, manual: 'include' }),
      ...links.slice(1),
    ]
    expect(castOf([pudding, character('tofu'), character('pip')], confirmed)).toBe(cast)
    const described = { ...pudding, description: 'A round cat', visualFeatures: 'Yellow' }
    expect(castOf([described, character('tofu'), character('pip')], links)).toBe(cast)
  })
})
