import { expect, it } from 'vitest'
import { character } from '../../testing/fixtures'
import {
  blankValues,
  createRequest,
  differing,
  draftRequest,
  filledDraftFields,
  followed,
  isNamed,
  isUnchanged,
  updateRequest,
  valuesOf,
  withAlias,
  withDraft,
} from './character-form'

const mochi = character('mochi', {
  name: 'Mochi',
  aliases: ['もち'],
  collectionIds: ['daily'],
  referenceStickerIds: ['s1'],
})

it('creates a character from trimmed values, with only the name required', () => {
  expect(createRequest(blankValues({ name: '  Mochi ', aliases: [' もち ', ' '] }))).toEqual({
    name: 'Mochi',
    aliases: ['もち'],
    species: '',
    description: '',
    visualFeatures: '',
    avatarStickerId: null,
    referenceStickerIds: [],
    collectionIds: [],
  })
})

it('sends only the fields an edit changed, since lists are replaced', () => {
  const base = valuesOf(mochi)
  expect(isUnchanged(updateRequest('mochi', base, { ...base, name: ' Mochi ' }))).toBe(true)
  expect(
    updateRequest('mochi', base, { ...base, species: 'Cat', referenceStickerIds: [] }),
  ).toEqual({ id: 'mochi', species: 'Cat', referenceStickerIds: [] })
  expect(updateRequest('mochi', base, { ...base, avatarStickerId: 's1' })).toEqual({
    id: 'mochi',
    avatarStickerId: 's1',
  })
})

it('takes what is saved now in every field left alone and keeps the others as typed', () => {
  const base = valuesOf(character('pip', { name: 'Pip', species: 'Mouse' }))
  // A space was just typed after the name.
  const values = { ...base, name: 'Pip ', species: 'Hamster' }
  const latest = { ...base, name: 'Pippin', species: 'Rabbit', collectionIds: ['friends'] }
  const next = followed(values, base, latest)
  expect(next).toEqual({ ...values, collectionIds: ['friends'] })
  expect(updateRequest('pip', latest, next)).toEqual({ id: 'pip', name: 'Pip', species: 'Hamster' })
})

it('finds fields whose value is in no other version', () => {
  const base = valuesOf(character('pip', { name: 'Pip', species: 'Mouse' }))
  const values = { ...base, species: 'Hamster', collectionIds: ['daily'] }
  const saved = { ...base, species: 'Rabbit', collectionIds: ['work'] }
  expect(differing(saved, base, values)).toEqual(['species', 'collectionIds'])
  expect(differing({ ...base, species: ' Hamster ' }, base, values)).toEqual([])
  // Typing back to where an edit began does not agree with what is saved.
  expect(differing(saved, base, { ...values, species: 'Mouse' })).toContain('species')
})

it('sees no change in the same collections or reference stickers in another order', () => {
  const pip = { collectionIds: ['work', 'daily'], referenceStickerIds: ['s2', 's1'] }
  const base = valuesOf(character('pip', pip))
  const saved = valuesOf(
    character('pip', { collectionIds: ['daily', 'work'], referenceStickerIds: ['s1', 's2'] }),
  )
  expect(isUnchanged(updateRequest('pip', base, saved))).toBe(true)
})

it('adds an alias unless it is blank, the name or already listed in another case', () => {
  const values = blankValues({ name: 'Mochi', aliases: ['Mochi-chan'] })
  expect(withAlias(values, ' もち ')).toEqual(['Mochi-chan', 'もち'])
  expect(withAlias(values, 'mochi')).toBe(values.aliases)
  expect(withAlias(values, 'MOCHI-CHAN')).toBe(values.aliases)
  expect(withAlias(values, '  ')).toBe(values.aliases)
})

it('drafts from the name and collections without sending photos, and only fills the drafted fields', () => {
  const values = blankValues({ name: ' Mochi ', referenceStickerIds: ['s1'], species: 'Cat' })
  expect(isNamed(values)).toBe(true)
  expect(isNamed({ ...values, referenceStickerIds: [] })).toBe(true)
  expect(isNamed({ ...values, name: ' ' })).toBe(false)
  expect(draftRequest(values)).toEqual({
    name: 'Mochi',
    collectionIds: [],
  })
  expect(filledDraftFields(values)).toEqual(['species'])
  const drafted = withDraft(values, {
    aliases: ['もち'],
    species: 'cat',
    description: 'A sleepy cat.',
    visualFeatures: 'yellow',
  })
  expect(drafted).toEqual({
    ...values,
    aliases: ['もち'],
    species: 'cat',
    description: 'A sleepy cat.',
    visualFeatures: 'yellow',
  })
  expect(withDraft(drafted, values)).toEqual(values)
})
