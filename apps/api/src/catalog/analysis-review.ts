import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { analysisSchema, keywordSchema, type Analysis } from '../contracts/inference.js'

const base = { stickerId: z.uuid(), baseRevisionId: z.uuid() }
const target = { ...base, reviewId: z.uuid() }
const content = z.string().refine((value) => !value.includes('\0'), 'Invalid null character.')
const label = content.trim().min(1)
const labels = z.array(label)
const fields = z.strictObject({
  text: content,
  description: label,
  characters: z.array(
    z
      .strictObject({
        name: label,
        characterId: z.uuid().nullable(),
        variantId: z.uuid().nullable(),
      })
      .refine(
        ({ characterId, variantId }) => !variantId || !!characterId,
        'A variant requires a character.',
      ),
  ),
  actions: labels,
  emotions: labels,
  intent: labels,
  tags: labels,
  motion: label.nullable(),
  keywords: keywordSchema,
})
const edits = fields
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Provide at least one change.')
export const manualReview = z.strictObject({ ...base, edits })
export const reviewDecision = z.discriminatedUnion('action', [
  z.strictObject({ ...target, action: z.literal('keep') }),
  z.strictObject({ ...target, action: z.literal('accept') }),
  z
    .strictObject({
      ...target,
      action: z.literal('merge'),
      fromCandidate: z.array(fields.keyof()).max(fields.keyof().options.length),
      edits: edits.optional(),
    })
    .refine(
      (input) => input.fromCandidate.length > 0 || !!input.edits,
      'Select fields or provide edits.',
    ),
])
export const reviewRecord = z.object({
  ...target,
  createdAt: z.iso.datetime(),
  model: z.string(),
  promptVersion: z.string(),
  candidate: analysisSchema,
  decision: z.enum(['keep', 'accept', 'merge']).nullable(),
  resultRevisionId: z.uuid().nullable(),
})
export type ManualReview = z.infer<typeof manualReview>
export type ReviewDecision = z.infer<typeof reviewDecision>

export function applyEdits(base: Analysis, edits: ManualReview['edits']) {
  const { characters, ...changes } = edits
  if (!characters) return { ...base, ...changes }
  return {
    ...base,
    ...changes,
    characters: characters.map((c) => c.name),
    characterIds: characters.map((c) => c.characterId),
    variantIds: characters.map((c) => c.variantId),
  }
}

export function mergeAnalysis(
  base: Analysis,
  candidate: Analysis,
  input: Extract<ReviewDecision, { action: 'merge' }>,
) {
  const merged = { ...base }
  function copy<K extends keyof Analysis>(key: K) {
    merged[key] = candidate[key]
  }
  for (const field of input.fromCandidate) {
    copy(field)
    if (field === 'characters') {
      copy('characterIds')
      copy('variantIds')
    }
  }
  if (input.edits) return applyEdits(merged, input.edits)
  return merged
}

export function canReuseEmbeddingForKeywords(base: Analysis, next: Analysis) {
  const { keywords, ...before } = base
  const { keywords: replacement, ...after } = next
  return (keywords !== undefined || replacement !== undefined) && isDeepStrictEqual(before, after)
}

// Keyword translations belong to literal lookup. Keep existing vectors comparable.
const embeddedFields = analysisSchema.omit({ characterIds: true, variantIds: true, keywords: true })
export function embeddingInput(data: Analysis | null) {
  const input = JSON.stringify(embeddedFields.parse(data))
  if (Buffer.byteLength(input) > 8000) return null
  return input
}
