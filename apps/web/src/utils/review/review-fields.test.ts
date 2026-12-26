import { expect, it } from 'vitest'
import { analysis } from '../../testing/fixtures'
import {
  changedFields,
  charactersOf,
  choose,
  chooseAll,
  correct,
  decisionOf,
  discardCorrection,
  draftFrom,
  editsOf,
  emptyDraft,
  invalidFields,
  isEdited,
  leavesOutSubject,
  linesOf,
  motionOf,
  resultOf,
  sourceOf,
  startCorrection,
  typedEdits,
  typeSubject,
  valuesOf,
  versionOf,
  withProfileNames,
} from './review-fields'

const base = valuesOf(
  analysis({
    text: 'ごろごろ\nにゃー',
    description: 'A cat naps.',
    characters: ['cat'],
    tags: ['cat'],
  }),
)
const candidate = valuesOf(
  analysis({
    text: 'ごろごろ',
    description: 'A yellow cat naps in the sun.',
    characters: ['Mochi'],
    characterIds: ['c1'],
    variantIds: ['v1'],
    tags: ['cat'],
  }),
)

it('keeps each character with its identity and appearance, even in older analyses', () => {
  expect(charactersOf(analysis({ characters: ['cat'] }))).toEqual([
    { name: 'cat', characterId: null, variantId: null },
  ])
  expect(candidate.characters).toEqual([{ name: 'Mochi', characterId: 'c1', variantId: 'v1' }])
  const relinked = { ...candidate, characters: [{ ...candidate.characters[0]!, variantId: null }] }
  expect(changedFields(candidate, relinked)).toEqual(['characters'])
})

it('lists the changed fields in the inspector order', () => {
  expect(changedFields(base, candidate)).toEqual(['text', 'description', 'characters'])
  expect(changedFields(base, base)).toEqual([])
})

it('starts a review from the proposal and a correction from the current version', () => {
  expect(sourceOf(emptyDraft, 'text', true)).toBe('proposal')
  expect(sourceOf(emptyDraft, 'text', false)).toBe('current')
  expect(resultOf(base, candidate, emptyDraft)).toEqual(candidate)
  expect(resultOf(base, undefined, emptyDraft)).toEqual(base)
})

it('accepts the whole proposal and keeps the whole current version', () => {
  expect(decisionOf(base, candidate, resultOf(base, candidate, emptyDraft))).toEqual({
    action: 'accept',
  })
  const kept = chooseAll(emptyDraft, 'current')
  expect(decisionOf(base, candidate, resultOf(base, candidate, kept))).toEqual({ action: 'keep' })
})

it('omits edits when the owner only chooses fields from the two versions', () => {
  const draft = choose(emptyDraft, 'text', 'current')
  expect(decisionOf(base, candidate, resultOf(base, candidate, draft))).toStrictEqual({
    action: 'merge',
    fromCandidate: ['description', 'characters'],
  })
})

it('keeps accurate lettering, takes a better character and corrects the description', () => {
  let draft = choose(emptyDraft, 'text', 'current')
  draft = startCorrection(draft, 'description', 'proposal', candidate.description)
  draft = correct(draft, 'description', 'A yellow cat naps on a cushion.')
  const result = resultOf(base, candidate, draft)
  expect(result.text).toBe('ごろごろ\nにゃー')
  expect(result.characters).toEqual(candidate.characters)
  expect(decisionOf(base, candidate, result)).toEqual({
    action: 'merge',
    fromCandidate: ['characters'],
    edits: { description: 'A yellow cat naps on a cushion.' },
  })
})

it('sends a correction only when it matches neither version', () => {
  let draft = startCorrection(emptyDraft, 'text', 'proposal', candidate.text)
  expect(decisionOf(base, candidate, resultOf(base, candidate, draft))).toEqual({
    action: 'accept',
  })
  draft = correct(draft, 'text', base.text)
  expect(decisionOf(base, candidate, resultOf(base, candidate, draft))).toEqual({
    action: 'merge',
    fromCandidate: ['description', 'characters'],
  })
  draft = correct(draft, 'text', '')
  expect(editsOf(base, candidate, resultOf(base, candidate, draft))).toEqual({ text: '' })
})

it('corrects an unchanged field of an identical proposal directly', () => {
  const draft = startCorrection(emptyDraft, 'tags', 'proposal', ['cat', 'nap'])
  expect(decisionOf(base, base, resultOf(base, base, emptyDraft))).toEqual({ action: 'keep' })
  expect(decisionOf(base, base, resultOf(base, base, draft))).toEqual({
    action: 'merge',
    fromCandidate: [],
    edits: { tags: ['cat', 'nap'] },
  })
})

it('keeps a correction after another version is chosen, and returns to its origin', () => {
  let draft = startCorrection(emptyDraft, 'text', 'current', base.text)
  draft = correct(draft, 'text', 'ごろ')
  draft = chooseAll(draft, 'proposal')
  expect(draft.corrections.text).toBe('ごろ')
  expect(resultOf(base, candidate, draft).text).toBe(candidate.text)
  // Typing in the correction chooses it again.
  draft = correct(draft, 'text', 'ごろん')
  expect(resultOf(base, candidate, draft).text).toBe('ごろん')
  draft = choose(draft, 'text', 'proposal')
  draft = choose(draft, 'text', 'correction')
  expect(resultOf(base, candidate, draft).text).toBe('ごろん')
  expect(versionOf(draft, 'text', true)).toBe('current')
  draft = discardCorrection(draft, 'text')
  expect(draft.corrections).toEqual({})
  expect(sourceOf(draft, 'text', true)).toBe('current')
})

it('has nothing to lose until a choice or a correction changes something', () => {
  expect(isEdited(base, candidate, emptyDraft)).toBe(false)
  expect(isEdited(base, undefined, emptyDraft)).toBe(false)
  // Pressing Correct, or taking everything from the proposal, changes nothing yet.
  const opened = startCorrection(emptyDraft, 'text', 'proposal', candidate.text)
  expect(isEdited(base, candidate, opened)).toBe(false)
  expect(isEdited(base, undefined, startCorrection(emptyDraft, 'text', 'current', base.text))).toBe(
    false,
  )
  expect(isEdited(base, candidate, chooseAll(emptyDraft, 'proposal'))).toBe(false)
})

it('can lose a picked version until the proposal is picked back', () => {
  const picked = choose(emptyDraft, 'text', 'current')
  expect(isEdited(base, candidate, picked)).toBe(true)
  expect(isEdited(base, candidate, choose(picked, 'text', 'proposal'))).toBe(false)
  expect(isEdited(base, candidate, chooseAll(emptyDraft, 'current'))).toBe(true)
})

it('can lose a typed correction, even one another version replaced', () => {
  let draft = startCorrection(emptyDraft, 'tags', 'current', base.tags)
  draft = correct(draft, 'tags', ['cat', 'nap'])
  expect(isEdited(base, candidate, draft)).toBe(true)
  expect(isEdited(base, undefined, draft)).toBe(true)
  expect(isEdited(base, candidate, choose(draft, 'tags', 'proposal'))).toBe(true)
  expect(isEdited(base, undefined, choose(draft, 'tags', 'current'))).toBe(true)
  expect(isEdited(base, candidate, correct(draft, 'tags', base.tags))).toBe(false)
  expect(isEdited(base, candidate, discardCorrection(draft, 'tags'))).toBe(false)
})

it('can lose a subject typed but not added, until its correction is discarded', () => {
  const opened = startCorrection(emptyDraft, 'characters', 'current', base.characters)
  const draft = { ...opened, subject: 'dog' }
  expect(isEdited(base, undefined, draft)).toBe(true)
  expect(isEdited(base, undefined, { ...draft, subject: ' ' })).toBe(false)
  expect(isEdited(base, undefined, startCorrection(draft, 'text', 'current', base.text))).toBe(true)
  expect(isEdited(base, undefined, discardCorrection(draft, 'text'))).toBe(true)
  expect(isEdited(base, undefined, discardCorrection(draft, 'characters'))).toBe(false)
})

it('leaves out a typed subject until it is cleared or another version is chosen', () => {
  const opened = startCorrection(emptyDraft, 'characters', 'proposal', candidate.characters)
  const typed = typeSubject(opened, 'dog')
  expect(leavesOutSubject(opened, true)).toBe(false)
  expect(leavesOutSubject(typed, true)).toBe(true)
  expect(leavesOutSubject(typeSubject(typed, ' '), true)).toBe(false)
  expect(leavesOutSubject(discardCorrection(typed, 'characters'), true)).toBe(false)
  const replaced = choose(typed, 'characters', 'proposal')
  expect(leavesOutSubject(replaced, true)).toBe(false)
  // Typing in the correction chooses it again.
  expect(leavesOutSubject(typeSubject(replaced, 'dogs'), true)).toBe(true)
})

it('tells what was typed from what was only opened or picked', () => {
  let draft = startCorrection(emptyDraft, 'text', 'proposal', candidate.text)
  draft = choose(draft, 'description', 'current')
  expect(typedEdits(base, candidate, draft)).toBeUndefined()
  draft = correct(draft, 'tags', ['cat', 'nap'])
  draft = choose(draft, 'tags', 'proposal')
  const typed = { corrections: { tags: ['cat', 'nap'] }, subject: '' }
  expect(typedEdits(base, candidate, draft)).toEqual(typed)
  // Another review may already say the same.
  expect(typedEdits(base, { ...candidate, tags: ['cat', 'nap'] }, typed)).toBeUndefined()
  expect(typedEdits(base, candidate, { corrections: {}, subject: 'dog' })?.subject).toBe('dog')
})

it('starts another review from what was typed for an earlier one', () => {
  const typed = { corrections: { tags: ['cat', 'nap'] }, subject: '' }
  const correcting = draftFrom(typed, base, undefined)
  expect(resultOf(base, undefined, correcting)).toEqual({ ...base, tags: ['cat', 'nap'] })
  const other = { ...candidate, tags: ['sun'] }
  const reviewing = draftFrom(typed, base, other)
  expect(resultOf(base, other, reviewing)).toEqual({ ...other, tags: ['cat', 'nap'] })
  expect(resultOf(base, other, discardCorrection(reviewing, 'tags'))).toEqual(other)
})

it('opens the characters again for a subject typed but not added', () => {
  const draft = draftFrom({ corrections: {}, subject: 'dog' }, base, candidate)
  expect(draft.subject).toBe('dog')
  expect(draft.corrections).toEqual({ characters: candidate.characters })
  expect(resultOf(base, candidate, draft)).toEqual(candidate)
  expect(leavesOutSubject(draft, true)).toBe(true)
})

it('corrects the current version without a proposal', () => {
  const draft = startCorrection(emptyDraft, 'motion', 'current', 'Waves.')
  expect(editsOf(base, undefined, resultOf(base, undefined, draft))).toEqual({ motion: 'Waves.' })
  expect(editsOf(base, undefined, resultOf(base, undefined, emptyDraft))).toEqual({})
})

it('requires a description and a name for every character', () => {
  let draft = startCorrection(emptyDraft, 'description', 'current', ' ')
  draft = startCorrection(draft, 'characters', 'current', [
    { name: '', characterId: null, variantId: null },
  ])
  expect(invalidFields(resultOf(base, undefined, draft))).toEqual(['description', 'characters'])
  expect(invalidFields(base)).toEqual([])
})

it('reads list corrections line by line and blank motion as none', () => {
  expect(linesOf(' waving \n\n  打招呼\n')).toEqual(['waving', '打招呼'])
  expect(linesOf('')).toEqual([])
  expect(motionOf('  ')).toBeNull()
  expect(motionOf('Spins twice.')).toBe('Spins twice.')
})

it('names corrected characters by their profiles and leaves subjects as written', () => {
  const edits = {
    text: 'Hi',
    characters: [
      { name: 'Mochi', characterId: 'c1', variantId: 'v1' },
      { name: 'dog', characterId: null, variantId: null },
    ],
  }
  expect(withProfileNames(edits, () => 'Mochi the cat')).toEqual({
    text: 'Hi',
    characters: [
      { name: 'Mochi the cat', characterId: 'c1', variantId: 'v1' },
      { name: 'dog', characterId: null, variantId: null },
    ],
  })
  expect(withProfileNames({ text: 'Hi' }, () => 'x')).toEqual({ text: 'Hi' })
})

const none = { en: [], 'zh-TW': [], 'zh-CN': [], ja: [] }

it('compares keywords as one field, as sets in each language', () => {
  const termed = valuesOf(
    analysis({ keywords: { ja: ['ねこ'], 'zh-CN': [], en: ['cat'], 'zh-TW': ['貓'] } }),
  )
  expect(changedFields(valuesOf(analysis()), termed)).toEqual(['keywords'])
  // The same terms in another order are the same keywords.
  const terms = termed.keywords ?? none
  const reordered = { ...termed, keywords: { ...terms, en: ['kitty', 'cat'] } }
  const widened = { ...termed, keywords: { ...terms, en: ['cat', 'kitty'] } }
  expect(changedFields(reordered, widened)).toEqual([])
  expect(editsOf(widened, undefined, reordered)).toEqual({})
})

it('tells missing keywords from keywords cleared in every language', () => {
  const missing = valuesOf(analysis())
  const empty = valuesOf(analysis({ keywords: none }))
  const termed = valuesOf(analysis({ keywords: { ...none, en: ['cat'] } }))
  expect(missing.keywords).toBeNull()
  expect(empty.keywords).toEqual(none)
  // Missing to empty, empty to missing and populated to empty are all changes.
  expect(changedFields(missing, empty)).toEqual(['keywords'])
  expect(changedFields(empty, missing)).toEqual(['keywords'])
  expect(changedFields(termed, empty)).toEqual(['keywords'])
  // Accepting an empty proposal over a legacy revision publishes it, not a keep.
  expect(decisionOf(missing, empty, empty)).toEqual({ action: 'accept' })
  // Choosing the legacy revision's missing keywords takes them from it; they cannot be an edit.
  const kept = resultOf(empty, missing, choose(emptyDraft, 'keywords', 'current'))
  expect(kept.keywords).toEqual(none)
  const fromMissing = resultOf(missing, empty, chooseAll(emptyDraft, 'current'))
  expect(fromMissing.keywords).toBeNull()
  expect(decisionOf(missing, empty, fromMissing)).toEqual({ action: 'keep' })
  expect(decisionOf(empty, missing, resultOf(empty, missing, emptyDraft))).toEqual({
    action: 'accept',
  })
  // Clearing every language is a correction the API receives as four empty lists.
  const cleared = resultOf(
    termed,
    undefined,
    correct(startCorrection(emptyDraft, 'keywords', 'current', termed.keywords), 'keywords', none),
  )
  expect(editsOf(termed, undefined, cleared)).toEqual({ keywords: none })
  // A correction opened on missing keywords and left alone changes nothing.
  const untouched = resultOf(
    missing,
    undefined,
    startCorrection(emptyDraft, 'keywords', 'current', null),
  )
  expect(editsOf(missing, undefined, untouched)).toEqual({})
  expect(invalidFields(untouched)).not.toContain('keywords')
})

it('keeps keywords within the API limits in every language', () => {
  const terms = Array.from({ length: 13 }, (_, index) => `term ${index}`)
  const over = { ...base, keywords: { ...none, ja: terms } }
  expect(invalidFields(over)).toEqual(['keywords'])
  expect(invalidFields({ ...over, keywords: { ...over.keywords, ja: terms.slice(1) } })).toEqual([])
  const repeated = { ...base, keywords: { ...none, 'zh-TW': ['耍廢', '耍廢'] } }
  expect(invalidFields(repeated)).toEqual(['keywords'])
  const long = { ...base, keywords: { ...none, en: ['x'.repeat(65)] } }
  expect(invalidFields(long)).toEqual(['keywords'])
})
