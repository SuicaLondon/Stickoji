import type { Analysis, PostBody } from '../../types/api'
import { sameKeywords, validKeywords, type Keywords } from '../sticker/keywords'

type Merge = Extract<PostBody<'/stickers/reviews/decide'>, { action: 'merge' }>
export type Edits = NonNullable<Merge['edits']>
export type AnalysisCharacter = NonNullable<Edits['characters']>[number]

// The generated fields a review compares, in the inspector's order. Manual tags and explicit
// character links are not among them: every decision keeps those as they are.
export const reviewFields = [
  'text',
  'description',
  'characters',
  'actions',
  'emotions',
  'intent',
  'tags',
  'motion',
  'keywords',
] as const satisfies readonly Merge['fromCandidate'][number][]
export type ReviewField = (typeof reviewFields)[number]
// Keywords are null where a version has none, as revisions from before multilingual search do.
// That is not the same as an empty list in every language, which an admin can choose.
type ValueField = Exclude<ReviewField, 'keywords'>
type FieldValues = Required<Pick<Edits, ValueField>>
export type ReviewValues = FieldValues & { keywords: Keywords | null }

// A character keeps its name, its identity and its appearance together, so a comparison or a
// choice never splits a name from the profile and variant it was matched to.
export function charactersOf(data: Analysis): AnalysisCharacter[] {
  return data.characters.map((name, index) => ({
    name,
    characterId: data.characterIds?.[index] ?? null,
    variantId: data.variantIds?.[index] ?? null,
  }))
}

export function valuesOf(data: Analysis): ReviewValues {
  const { text, description, actions, emotions, intent, tags, motion } = data
  return {
    text,
    description,
    characters: charactersOf(data),
    actions,
    emotions,
    intent,
    tags,
    motion,
    keywords: data.keywords ?? null,
  }
}

// Values are plain data built in a fixed key order, so their JSON compares them.
export const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

// Keywords are sets: the same terms in another order are the same keywords.
export function sameIn(field: ReviewField, a: ReviewValues, b: ReviewValues) {
  if (field === 'keywords') return sameKeywords(a.keywords, b.keywords)
  return sameValue(a[field], b[field])
}

export const changedFields = (before: ReviewValues, after: ReviewValues) =>
  reviewFields.filter((field) => !sameIn(field, before, after))

// Where a field's result comes from: either whole version, or the admin's own correction.
export type Version = 'current' | 'proposal'
export type Source = Version | 'correction'

// The admin's choices so far. A correction stays available after another version is chosen,
// and discarding it returns to the version it started from.
export type ReviewDraft = {
  picks: Partial<Record<ReviewField, Source>>
  corrections: Partial<ReviewValues>
  origins: Partial<Record<ReviewField, Version>>
  // A subject typed beside the corrected characters but not added to them yet.
  subject: string
}

export const emptyDraft: ReviewDraft = { picks: {}, corrections: {}, origins: {}, subject: '' }

// A review starts from the proposal the admin asked for; a correction starts from the current
// version, the only one there is.
export function sourceOf(draft: ReviewDraft, field: ReviewField, proposed: boolean): Source {
  const pick = draft.picks[field]
  if (pick === 'correction' && draft.corrections[field] === undefined) return 'current'
  if (pick !== undefined) return pick
  if (proposed) return 'proposal'
  return 'current'
}

export function versionOf(draft: ReviewDraft, field: ReviewField, proposed: boolean): Version {
  const source = sourceOf(draft, field, proposed)
  if (source === 'correction') return draft.origins[field] ?? 'current'
  return source
}

export const choose = (draft: ReviewDraft, field: ReviewField, source: Source): ReviewDraft => ({
  ...draft,
  picks: { ...draft.picks, [field]: source },
})

// Every field takes the same version. Corrections stay, unchosen, until they are discarded.
export function chooseAll(draft: ReviewDraft, version: Version): ReviewDraft {
  const picks: ReviewDraft['picks'] = {}
  for (const field of reviewFields) picks[field] = version
  return { ...draft, picks }
}

export function startCorrection<F extends ReviewField>(
  draft: ReviewDraft,
  field: F,
  from: Version,
  value: ReviewValues[F],
): ReviewDraft {
  return {
    ...draft,
    picks: { ...draft.picks, [field]: 'correction' },
    corrections: { ...draft.corrections, [field]: value },
    origins: { ...draft.origins, [field]: from },
  }
}

// Typing in a correction chooses it again, even after another version was chosen.
export const correct = <F extends ReviewField>(
  draft: ReviewDraft,
  field: F,
  value: ReviewValues[F],
): ReviewDraft => ({
  ...draft,
  picks: { ...draft.picks, [field]: 'correction' },
  corrections: { ...draft.corrections, [field]: value },
})

// A subject to add is typed in the corrected characters, so it chooses them again too.
export const typeSubject = (draft: ReviewDraft, subject: string): ReviewDraft => ({
  ...choose(draft, 'characters', 'correction'),
  subject,
})

// Whether the corrected characters lack a subject only because it was typed and not added. Choosing
// another version sets the whole correction aside, so nothing is missing then.
export const leavesOutSubject = (draft: ReviewDraft, proposed: boolean) =>
  draft.subject.trim() !== '' && sourceOf(draft, 'characters', proposed) === 'correction'

export function discardCorrection(draft: ReviewDraft, field: ReviewField): ReviewDraft {
  const corrections = { ...draft.corrections }
  const origins = { ...draft.origins }
  let { subject } = draft
  delete corrections[field]
  delete origins[field]
  if (field === 'characters') subject = ''
  return {
    picks: { ...draft.picks, [field]: draft.origins[field] ?? 'current' },
    corrections,
    origins,
    subject,
  }
}

function chosenValue<F extends ReviewField>(
  field: F,
  base: ReviewValues,
  candidate: ReviewValues | undefined,
  draft: ReviewDraft,
): ReviewValues[F] {
  const source = sourceOf(draft, field, candidate !== undefined)
  const correction = draft.corrections[field]
  if (source === 'correction' && correction !== undefined) return correction
  if (source === 'proposal' && candidate !== undefined) return candidate[field]
  return base[field]
}

// The analysis the admin's choices add up to, as it would be published.
export function resultOf(
  base: ReviewValues,
  candidate: ReviewValues | undefined,
  draft: ReviewDraft,
): ReviewValues {
  const value = <F extends ReviewField>(field: F) => chosenValue(field, base, candidate, draft)
  return {
    text: value('text'),
    description: value('description'),
    characters: value('characters'),
    actions: value('actions'),
    emotions: value('emotions'),
    intent: value('intent'),
    tags: value('tags'),
    motion: value('motion'),
    keywords: value('keywords'),
  }
}

// Missing keywords cannot be sent as a correction; they only come from a version without them.
function copy(edits: Edits, values: ReviewValues, field: ReviewField) {
  if (field === 'keywords') {
    if (values.keywords !== null) edits.keywords = values.keywords
    return
  }
  copyValue(edits, values, field)
}

function copyValue<F extends ValueField>(edits: Edits, values: FieldValues, field: F) {
  edits[field] = values[field]
}

// Whole-field replacements for every field the result takes from neither version. Without a
// proposal, every change from the current version is one.
export function editsOf(
  base: ReviewValues,
  candidate: ReviewValues | undefined,
  result: ReviewValues,
): Edits {
  const edits: Edits = {}
  for (const field of reviewFields) {
    if (sameIn(field, result, base)) continue
    if (candidate !== undefined && sameIn(field, result, candidate)) continue
    copy(edits, result, field)
  }
  return edits
}

// The fields the result takes from the proposal, and the ones it corrects.
export const takenFields = (base: ReviewValues, candidate: ReviewValues, result: ReviewValues) =>
  reviewFields.filter((field) => !sameIn(field, result, base) && sameIn(field, result, candidate))

export function correctedFields(
  base: ReviewValues,
  candidate: ReviewValues | undefined,
  result: ReviewValues,
) {
  const edits = editsOf(base, candidate, result)
  return reviewFields.filter((field) => edits[field] !== undefined)
}

// What the admin typed: corrections that match neither version, even ones that another version
// replaced, and a subject not added yet.
export type TypedEdits = { corrections: Edits; subject: string }

export function typedEdits(
  base: ReviewValues,
  candidate: ReviewValues | undefined,
  { corrections, subject }: Pick<ReviewDraft, 'corrections' | 'subject'>,
): TypedEdits | undefined {
  const typed = editsOf(base, candidate, { ...base, ...corrections })
  if (Object.keys(typed).length === 0 && subject.trim() === '') return undefined
  return { corrections: typed, subject }
}

// A new review's choices, starting with what the admin typed for an earlier one. Discarding a
// correction there returns to the version that review starts from.
export function draftFrom(
  { corrections, subject }: TypedEdits,
  base: ReviewValues,
  candidate: ReviewValues | undefined,
): ReviewDraft {
  const values: Partial<ReviewValues> = { ...corrections }
  // A subject is typed beside corrected characters, so those open with it.
  if (subject.trim() !== '') values.characters ??= (candidate ?? base).characters
  let draft: ReviewDraft = { ...emptyDraft, subject }
  for (const field of reviewFields) {
    const value = values[field]
    if (value === undefined) continue
    draft = startCorrection(draft, field, versionOf(draft, field, candidate !== undefined), value)
  }
  return draft
}

// Whether leaving the review now would lose something: a choice that changes what it started
// from, or anything typed.
export const isEdited = (
  base: ReviewValues,
  candidate: ReviewValues | undefined,
  draft: ReviewDraft,
) =>
  changedFields(candidate ?? base, resultOf(base, candidate, draft)).length > 0 ||
  typedEdits(base, candidate, draft) !== undefined

export type Decision =
  | { action: 'keep' }
  | { action: 'accept' }
  | { action: 'merge'; fromCandidate: ReviewField[]; edits?: Edits }

// The smallest request that publishes the result. A result equal to the current version keeps
// it; one equal to the whole proposal accepts it; anything else merges the fields taken from
// the proposal with the corrected ones.
export function decisionOf(
  base: ReviewValues,
  candidate: ReviewValues,
  result: ReviewValues,
): Decision {
  const fromCandidate = takenFields(base, candidate, result)
  const edits = editsOf(base, candidate, result)
  const corrected = Object.keys(edits).length > 0
  if (!corrected && fromCandidate.length === 0) return { action: 'keep' }
  if (!corrected && fromCandidate.length === changedFields(base, candidate).length)
    return { action: 'accept' }
  if (!corrected) return { action: 'merge', fromCandidate }
  return { action: 'merge', fromCandidate, edits }
}

// What the review offers, from one place: whether keeping is the recommendation, and the request
// the publish button sends, if there is one. A result that matches the current version keeps
// it; a proposal identical to the current version can still be published whole, recording the
// reanalysis as a new revision, but only while nothing is corrected. Any correction publishes
// through the decision that carries it.
export type ReviewPlan = { recommended: 'keep' | 'publish'; publish: Decision | undefined }

export function planOf(
  base: ReviewValues,
  candidate: ReviewValues,
  result: ReviewValues,
): ReviewPlan {
  const decision = decisionOf(base, candidate, result)
  if (decision.action !== 'keep') return { recommended: 'publish', publish: decision }
  if (changedFields(base, candidate).length === 0)
    return { recommended: 'keep', publish: { action: 'accept' } }
  return { recommended: 'keep', publish: undefined }
}

// A corrected list of characters names each linked one by its profile's current name, as the
// API requires; a profile renamed since the analysis would otherwise be refused.
export function withProfileNames(edits: Edits, nameOf: (id: string) => string | undefined): Edits {
  if (edits.characters === undefined) return edits
  const characters = edits.characters.map((character) => {
    if (character.characterId === null) return character
    return { ...character, name: nameOf(character.characterId) ?? character.name }
  })
  return { ...edits, characters }
}

// A description cannot be empty, every character needs a name, and keywords follow the API's
// limits in every language. Every other field may be cleared: empty lettering means no
// lettering, and an empty list means none.
const valid: Partial<Record<ReviewField, (result: ReviewValues) => boolean>> = {
  description: (result) => result.description.trim() !== '',
  characters: (result) => result.characters.every((character) => character.name.trim() !== ''),
  keywords: (result) => validKeywords(result.keywords),
}

export const invalidFields = (result: ReviewValues): ReviewField[] =>
  reviewFields.filter((field) => valid[field]?.(result) === false)

// One list item per line, without blank lines or surrounding spaces.
export const linesOf = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')

// Blank motion means none, as on a still image.
export function motionOf(text: string) {
  if (text.trim() === '') return null
  return text
}
