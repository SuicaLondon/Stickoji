import { expect, it } from 'vitest'
import { differing, followed, variantRequest, variantValues } from './variant-form'

const base = variantValues({
  id: 'tabby',
  characterId: 'mochi',
  name: 'Tabby suit',
  aliases: ['Ginger', 'Striped'],
  visualFeatures: 'Striped hood',
  costume: false,
  avatarStickerId: null,
})

it('starts blank for a new variant and with its aliases in one line for a saved one', () => {
  expect(variantValues(undefined)).toEqual({
    name: '',
    aliases: '',
    visualFeatures: '',
    costume: false,
    avatarStickerId: null,
  })
  expect(base.aliases).toBe('Ginger, Striped')
})

it('sends trimmed text and each alias once, split at either comma', () => {
  const values = {
    name: ' Tiger suit ',
    aliases: 'Ginger，トラ, Ginger, ',
    visualFeatures: ' Hood ',
    costume: true,
    avatarStickerId: 's1',
  }
  expect(variantRequest(values)).toEqual({
    name: 'Tiger suit',
    aliases: ['Ginger', 'トラ'],
    visualFeatures: 'Hood',
    costume: true,
    avatarStickerId: 's1',
  })
})

it('takes what is saved now in every field left alone and keeps the others as typed', () => {
  const values = { ...base, name: 'Tiger suit', aliases: 'Ginger,Striped, ', visualFeatures: '' }
  const latest = { ...base, name: 'Lion suit', aliases: 'Ginger', avatarStickerId: 's1' }
  expect(followed(values, base, latest)).toEqual({
    name: 'Tiger suit',
    aliases: 'Ginger',
    visualFeatures: '',
    costume: false,
    avatarStickerId: 's1',
  })
  // The space someone just typed stays while another field changes.
  const typing = { ...base, name: 'Tabby suit ' }
  expect(followed(typing, base, { ...base, costume: true })).toEqual({ ...typing, costume: true })
})

it('finds fields whose saved value is in no other version', () => {
  const values = { ...base, name: 'Tiger suit', aliases: 'Ginger', avatarStickerId: 's1' }
  const saved = { ...values, name: ' Tiger suit ', aliases: 'Striped', avatarStickerId: 's2' }
  expect(differing(saved, base, values)).toEqual(['aliases', 'avatarStickerId'])
  expect(differing(base, base, values)).toEqual([])
  expect(differing(saved, base)).toEqual(['name', 'aliases', 'avatarStickerId'])
})
