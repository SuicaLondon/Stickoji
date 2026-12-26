import type {
  Character,
  CharacterDraft,
  CharacterInput,
  CharacterUpdate,
  DraftRequest,
} from '../../types/api'
import { normalized } from './character-filter'

// The API's limits on a profile.
export const limits = {
  name: 100,
  alias: 100,
  aliases: 20,
  species: 100,
  description: 500,
  visualFeatures: 500,
  references: 8,
}

// Everything the profile form edits. Text stays as typed until it is sent.
export type CharacterValues = {
  name: string
  aliases: string[]
  species: string
  description: string
  visualFeatures: string
  avatarStickerId: string | null
  referenceStickerIds: string[]
  collectionIds: string[]
}

// The fields an AI draft writes.
export const draftFields = ['aliases', 'species', 'description', 'visualFeatures'] as const

export const blankValues = (fields: Partial<CharacterValues> = {}): CharacterValues => ({
  name: '',
  aliases: [],
  species: '',
  description: '',
  visualFeatures: '',
  avatarStickerId: null,
  referenceStickerIds: [],
  collectionIds: [],
  ...fields,
})

// Reference stickers and collections have no order of their own, so they are sorted to compare as
// the same.
export const valuesOf = (character: Character): CharacterValues => ({
  name: character.name,
  aliases: character.aliases,
  species: character.species,
  description: character.description,
  visualFeatures: character.visualFeatures,
  avatarStickerId: character.avatarStickerId,
  referenceStickerIds: character.referenceStickerIds.toSorted(),
  collectionIds: character.collectionIds.toSorted(),
})

// Adds a typed alias unless it is blank, the name itself or already listed in another case.
export function withAlias(values: CharacterValues, alias: string) {
  const text = alias.trim()
  const known = [values.name, ...values.aliases].map(normalized)
  if (text === '' || known.includes(normalized(text))) return values.aliases
  return [...values.aliases, text]
}

const trimmed = (values: CharacterValues): CharacterInput => ({
  name: values.name.trim(),
  aliases: values.aliases.map((alias) => alias.trim()).filter((alias) => alias !== ''),
  species: values.species.trim(),
  description: values.description.trim(),
  visualFeatures: values.visualFeatures.trim(),
  avatarStickerId: values.avatarStickerId,
  referenceStickerIds: values.referenceStickerIds,
  collectionIds: values.collectionIds,
})

export const createRequest = (values: CharacterValues) => trimmed(values)

export const same = (left: unknown, right: unknown) =>
  JSON.stringify(left) === JSON.stringify(right)

export const fieldsOf = <T extends object>(values: T) => Object.keys(values) as (keyof T)[]

export type CharacterField = keyof CharacterValues

// The fields the form changed since it opened, and only those, since the API replaces every list
// it receives. A field saved elsewhere meanwhile keeps that value unless it was edited here too.
export function updateRequest(
  id: string,
  base: CharacterValues,
  values: CharacterValues,
): CharacterUpdate {
  const next = trimmed(values)
  const before = trimmed(base)
  const changes: CharacterUpdate = { id }
  for (const field of fieldsOf(next))
    if (!same(next[field], before[field])) Object.assign(changes, { [field]: next[field] })
  return changes
}

// Fields edited here that were also saved elsewhere, to something else, since the form opened.
// Saving would replace that other change, so the form asks first. A version the admin has `seen`
// was asked about already.
export function conflicts(
  base: CharacterValues,
  values: CharacterValues,
  saved: CharacterValues,
  seen = base,
): CharacterField[] {
  const next = trimmed(values)
  const before = trimmed(base)
  const now = trimmed(saved)
  const known = trimmed(seen)
  return fieldsOf(next).filter(
    (field) =>
      !same(next[field], before[field]) &&
      !same(now[field], before[field]) &&
      !same(now[field], next[field]) &&
      !same(now[field], known[field]),
  )
}

// Copies the given fields from one set of values onto another.
export const withFields = <T extends object>(values: T, source: T, fields: (keyof T)[]): T => ({
  ...values,
  ...Object.fromEntries(fields.map((field) => [field, source[field]])),
})

const valueFields = Object.keys(blankValues()) as CharacterField[]

// The fields the form has not changed since it opened, as typed.
const untouched = (base: CharacterValues, values: CharacterValues) =>
  valueFields.filter((field) => same(values[field], base[field]))

// What the form shows while it edits a saved character: the fields changed here, and the saved
// value of every other field, so a change saved elsewhere meanwhile shows up in the form.
export function shownValues(
  base: CharacterValues,
  values: CharacterValues,
  saved: CharacterValues | undefined,
) {
  if (saved === undefined) return values
  return withFields(values, saved, untouched(base, values))
}

// Where an edit is measured from: a field changed for the first time starts from its saved
// value, so the change builds on what is saved now rather than on what the form opened with.
export function rebased(
  base: CharacterValues,
  values: CharacterValues,
  saved: CharacterValues | undefined,
  fields: CharacterField[],
) {
  if (saved === undefined) return base
  const first = untouched(base, values).filter((field) => fields.includes(field))
  return withFields(base, saved, first)
}

// Puts the given fields back to where the form started, so they show the saved value again.
export const reverted = (
  values: CharacterValues,
  base: CharacterValues,
  fields: CharacterField[],
) => withFields(values, base, fields)

export const isUnchanged = (request: CharacterUpdate) => Object.keys(request).length === 1

// Which draft fields hold something the draft would replace.
export const filledDraftFields = (values: CharacterValues) =>
  draftFields.filter((field) => values[field].length > 0)

// The fields an AI draft writes, from the draft or from the values it replaced.
export const draftedValues = (draft: CharacterDraft) => ({
  aliases: draft.aliases,
  species: draft.species,
  description: draft.description,
  visualFeatures: draft.visualFeatures,
})

export const withDraft = (values: CharacterValues, draft: CharacterDraft): CharacterValues => ({
  ...values,
  ...draftedValues(draft),
})

export const isNamed = (values: CharacterValues) => values.name.trim() !== ''

export const draftRequest = (values: CharacterValues): DraftRequest => ({
  name: values.name.trim(),
  collectionIds: values.collectionIds,
})
