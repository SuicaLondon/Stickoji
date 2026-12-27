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

// Fields whose value is in none of the other versions.
export const fieldsUnlike = <T extends object>(values: T, ...others: T[]) =>
  fieldsOf(values).filter((field) => others.every((other) => !same(other[field], values[field])))

// The same for versions of a profile, compared as they are sent.
export const differing = (values: CharacterValues, ...others: CharacterValues[]) =>
  fieldsUnlike(trimmed(values), ...others.map(trimmed))

// Only the fields that differ from the saved profile, since the API replaces every list it
// receives. A change saved elsewhere meanwhile then stays, unless its field was edited here too.
export function updateRequest(id: string, saved: CharacterValues, values: CharacterValues) {
  const next = trimmed(values)
  const changes: CharacterUpdate = { id }
  for (const field of differing(values, saved)) Object.assign(changes, { [field]: next[field] })
  return changes
}

// Copies the given fields from one set of values onto another.
export const withFields = <T extends object>(values: T, source: T, fields: (keyof T)[]): T => ({
  ...values,
  ...Object.fromEntries(fields.map((field) => [field, source[field]])),
})

// The form's values once `latest` replaces `saved`: the fields left alone take the new value. One
// with a space just typed is not left alone, so nothing changes under the cursor.
export const followed = (
  values: CharacterValues,
  saved: CharacterValues,
  latest: CharacterValues,
) =>
  withFields(
    values,
    latest,
    fieldsOf(values).filter((field) => same(values[field], saved[field])),
  )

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
