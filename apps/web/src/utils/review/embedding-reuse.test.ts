import { expect, it } from 'vitest'
import { analysis } from '../../testing/fixtures'
import type { Analysis } from '../../types/api'
import { publishedBy, reusesEmbedding, sameStructure } from './embedding-reuse'
import {
  chooseAll,
  correct,
  decisionOf,
  emptyDraft,
  planOf,
  resultOf,
  startCorrection,
  valuesOf,
  withProfileNames,
} from './review-fields'

const none = { en: [], 'zh-TW': [], 'zh-CN': [], ja: [] }
const keywords = { ...none, en: ['nap'], ja: ['ねむい'] }
const current = analysis({ description: 'A cat naps.', characters: ['cat'], tags: ['cat'] })

// What the review would publish with the publish button, and whether the API reuses the embedding.
function predict(base: Analysis, proposal: Analysis) {
  const before = valuesOf(base)
  const after = valuesOf(proposal)
  const { publish } = planOf(before, after, resultOf(before, after, emptyDraft))
  if (publish === undefined) return false
  return reusesEmbedding(base, publishedBy(base, proposal, publish))
}

it('compares stored structures strictly, as the API does', () => {
  expect(sameStructure({ a: [1, { b: null }] }, { a: [1, { b: null }] })).toBe(true)
  expect(sameStructure({ a: undefined }, {})).toBe(false)
  expect(sameStructure({ a: [null] }, { a: [] })).toBe(false)
  expect(sameStructure({ a: null }, { a: undefined })).toBe(false)
  expect(sameStructure([1, 2], [2, 1])).toBe(false)
})

it('charges for a proposal whose appearances are written out where the current has none', () => {
  // Both read as one unlinked character, but the API compares the stored structures.
  const proposal = { ...current, characterIds: [null], variantIds: [null], keywords }
  expect(predict(current, proposal)).toBe(false)
  const partial = { ...current, variantIds: [null], keywords }
  expect(predict(current, partial)).toBe(false)
  expect(predict(current, { ...current, keywords })).toBe(true)
})

it('reuses the embedding for an identical proposal that has keywords', () => {
  const termed = { ...current, keywords }
  // The publish button accepts the identical proposal, which the API publishes for free.
  expect(publishedBy(termed, termed, { action: 'accept' })).toBe(termed)
  expect(predict(termed, termed)).toBe(true)
  // Without keywords on either side the API always embeds.
  expect(predict(current, current)).toBe(false)
  expect(reusesEmbedding(current, current)).toBe(false)
})

it('never reuses the embedding for keep', () => {
  expect(publishedBy(current, { ...current, keywords }, { action: 'keep' })).toBeUndefined()
  expect(reusesEmbedding(current, undefined)).toBe(false)
})

it('builds a merge as the API does, copying a field the proposal lacks', () => {
  const linked = { ...current, characterIds: ['c1'], keywords }
  const proposal = { ...current, characters: ['Mochi'], keywords: none }
  const merged = publishedBy(linked, proposal, { action: 'merge', fromCandidate: ['characters'] })
  // The characters bring their links along, set to undefined where the proposal has none.
  expect(merged).toHaveProperty('characterIds', undefined)
  expect(merged).toHaveProperty('variantIds', undefined)
  expect(reusesEmbedding(linked, merged)).toBe(false)
  // Taking only the keywords keeps everything else as it is.
  const words = publishedBy(linked, proposal, { action: 'merge', fromCandidate: ['keywords'] })
  expect(reusesEmbedding(linked, words)).toBe(true)
  // A field copied from a proposal that lacks it becomes undefined, which the API embeds.
  const legacy = { ...current, keywords }
  const before = publishedBy(
    legacy,
    { ...legacy, keywords: undefined },
    {
      action: 'merge',
      fromCandidate: ['keywords'],
    },
  )
  expect(before).toHaveProperty('keywords', undefined)
  expect(reusesEmbedding(legacy, before)).toBe(true)
})

it('reads corrections as the API does', () => {
  const termed = { ...current, keywords }
  // Labels lose their surrounding spaces, so this correction leaves the analysis unchanged.
  const spaced = publishedBy(termed, termed, {
    action: 'merge',
    fromCandidate: [],
    edits: { description: ' A cat naps. ', tags: [' cat '], keywords: none },
  })
  expect(reusesEmbedding(termed, spaced)).toBe(true)
  // Lettering keeps its spaces, so a spaced lettering is a change.
  const lettered = publishedBy(termed, termed, {
    action: 'merge',
    fromCandidate: [],
    edits: { text: ' ', keywords: none },
  })
  expect(reusesEmbedding(termed, lettered)).toBe(false)
  // A corrected character list writes out its links, which a legacy analysis lacks.
  const relinked = publishedBy(termed, termed, {
    action: 'merge',
    fromCandidate: [],
    edits: { characters: [{ name: 'cat', characterId: null, variantId: null }] },
  })
  expect(relinked).toMatchObject({ characterIds: [null], variantIds: [null] })
  expect(reusesEmbedding(termed, relinked)).toBe(false)
})

it('predicts the decision the review sends when every field keeps the current version', () => {
  const before = valuesOf({ ...current, keywords })
  const after = valuesOf({ ...current, keywords: none })
  const decision = decisionOf(
    before,
    after,
    resultOf(before, after, chooseAll(emptyDraft, 'current')),
  )
  expect(decision).toEqual({ action: 'keep' })
})

// An identical proposal, then a correction of one field; what the review would send and whether
// the API reuses the embedding for it.
function correctedPlan(
  data: Analysis,
  edit: (values: ReturnType<typeof valuesOf>) => ReturnType<typeof valuesOf>,
) {
  const values = valuesOf(data)
  const changed = edit(values)
  let draft = emptyDraft
  for (const field of ['text', 'description', 'characters', 'keywords'] as const) {
    if (JSON.stringify(changed[field]) === JSON.stringify(values[field])) continue
    draft = correct(startCorrection(draft, field, 'proposal', values[field]), field, changed[field])
  }
  const plan = planOf(values, values, resultOf(values, values, draft))
  let reuses = false
  if (plan.publish !== undefined)
    reuses = reusesEmbedding(data, publishedBy(data, data, plan.publish))
  return { plan, reuses }
}

it('publishes an identical proposal whole only while nothing is corrected', () => {
  const termed = { ...current, keywords }
  expect(correctedPlan(termed, (values) => values)).toEqual({
    plan: { recommended: 'keep', publish: { action: 'accept' } },
    reuses: true,
  })
  expect(correctedPlan(current, (values) => values).plan.publish).toEqual({ action: 'accept' })
})

it('sends every correction of an identical proposal as a merge', () => {
  const termed = { ...current, keywords }
  const lettered = correctedPlan(termed, (values) => ({ ...values, text: 'New lettering' }))
  expect(lettered).toEqual({
    plan: {
      recommended: 'publish',
      publish: { action: 'merge', fromCandidate: [], edits: { text: 'New lettering' } },
    },
    reuses: false,
  })
  const described = correctedPlan(termed, (values) => ({ ...values, description: 'A cat.' }))
  expect(described.plan.publish).toEqual({
    action: 'merge',
    fromCandidate: [],
    edits: { description: 'A cat.' },
  })
  const linked = correctedPlan(termed, (values) => ({
    ...values,
    characters: [{ name: 'Mochi', characterId: 'c1', variantId: 'v1' }],
  }))
  expect(linked.plan.publish).toEqual({
    action: 'merge',
    fromCandidate: [],
    edits: { characters: [{ name: 'Mochi', characterId: 'c1', variantId: 'v1' }] },
  })
  expect(linked.reuses).toBe(false)
  // A keywords-only correction is still a merge, and still reuses the embedding.
  const worded = correctedPlan(termed, (values) => ({
    ...values,
    keywords: { ...none, en: ['sleepy'] },
  }))
  expect(worded).toEqual({
    plan: {
      recommended: 'publish',
      publish: {
        action: 'merge',
        fromCandidate: [],
        edits: { keywords: { ...none, en: ['sleepy'] } },
      },
    },
    reuses: true,
  })
})

it('publishes corrected characters under their profiles current names, and nothing else', () => {
  const proposal = analysis({
    description: 'A cat naps.',
    characters: ['PreviousName'],
    characterIds: ['c1'],
    variantIds: ['v1'],
  })
  const nameOf = (id: string) => ({ c1: 'CurrentName' })[id]
  // Taken whole, the proposal keeps the name it was analyzed with.
  expect(publishedBy(current, proposal, { action: 'accept' })?.characters).toEqual(['PreviousName'])
  // Corrected, the linked character is named as the API will name it, keeping its links, and
  // an unidentified subject keeps the name it was given.
  const edits = withProfileNames(
    {
      characters: [
        { name: 'PreviousName', characterId: 'c1', variantId: 'v1' },
        { name: 'SecondSubject', characterId: null, variantId: null },
      ],
    },
    nameOf,
  )
  const corrected = publishedBy(current, proposal, { action: 'merge', fromCandidate: [], edits })
  expect(corrected).toMatchObject({
    characters: ['CurrentName', 'SecondSubject'],
    characterIds: ['c1', null],
    variantIds: ['v1', null],
  })
  expect(proposal.characters).toEqual(['PreviousName'])
})
