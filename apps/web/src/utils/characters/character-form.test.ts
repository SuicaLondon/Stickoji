import { expect, it } from 'vitest'
import { character } from '../../testing/fixtures'
import {
  blankValues,
  isNamed,
  conflicts,
  createRequest,
  draftRequest,
  filledDraftFields,
  isUnchanged,
  updateRequest,
  valuesOf,
  rebased,
  reverted,
  shownValues,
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

it('measures an edit from where the form opened, so changes saved elsewhere stay', () => {
  const pip = character('pip', { name: 'Pip' })
  const base = valuesOf(pip)
  // Another tab links Pip to a collection while this form changes only the species.
  const saved = valuesOf({ ...pip, collectionIds: ['friends'] })
  const values = { ...base, species: 'Mouse' }
  expect(updateRequest('pip', base, values)).toEqual({ id: 'pip', species: 'Mouse' })
  expect(conflicts(base, values, saved)).toEqual([])
})

it('finds fields changed both here and elsewhere, unless both chose the same value', () => {
  const base = valuesOf(character('pip', { name: 'Pip', species: 'Mouse' }))
  const values = { ...base, species: 'Hamster', collectionIds: ['daily'] }
  expect(conflicts(base, values, { ...base, species: 'Rabbit' })).toEqual(['species'])
  expect(conflicts(base, values, { ...base, species: ' Hamster ' })).toEqual([])
  expect(conflicts(base, values, { ...base, collectionIds: ['work'] })).toEqual(['collectionIds'])
  expect(conflicts(base, values, { ...base, aliases: ['ピップ'] })).toEqual([])
  // Keeping this version answers for the change already shown, not for the next one.
  const seen = { ...base, species: 'Rabbit' }
  expect(conflicts(base, values, seen, seen)).toEqual([])
  expect(conflicts(base, values, base, seen)).toEqual([])
  expect(conflicts(base, values, { ...base, species: 'Vole' }, seen)).toEqual(['species'])
  // Taking the saved version puts the field back to where the form started.
  expect(reverted(values, base, ['species'])).toEqual({ ...values, species: 'Mouse' })
})

it('sees no change in the same collections or reference stickers in another order', () => {
  const pip = { collectionIds: ['work', 'daily'], referenceStickerIds: ['s2', 's1'] }
  const base = valuesOf(character('pip', pip))
  const saved = valuesOf(
    character('pip', { collectionIds: ['daily', 'work'], referenceStickerIds: ['s1', 's2'] }),
  )
  expect(isUnchanged(updateRequest('pip', base, saved))).toBe(true)
})

it('shows what was saved elsewhere in the fields the form left alone', () => {
  const base = valuesOf(character('pip', { name: 'Pip', species: 'Mouse' }))
  const values = { ...base, species: 'Hamster' }
  const saved = { ...base, species: 'Rabbit', collectionIds: ['friends'] }
  expect(shownValues(base, values, saved)).toEqual({ ...values, collectionIds: ['friends'] })
  expect(shownValues(base, values, undefined)).toBe(values)
  // A field changed for the first time builds on its saved value; one already changed does not.
  expect(rebased(base, values, saved, ['collectionIds'])).toEqual({
    ...base,
    collectionIds: ['friends'],
  })
  expect(rebased(base, values, saved, ['species'])).toEqual(base)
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
