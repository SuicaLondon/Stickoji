import type { CharacterDetails, Variant } from '../catalog/characters.js'
import { z } from 'zod'
import { toolSchema } from '../search/contracts.js'

export const dimensions = 256
export const analysisFrameCounts = { still: 1, animation: 4 } as const

const keyword = z
  .string()
  .normalize('NFKC')
  .trim()
  .overwrite((value) => value.replace(/\s+/gu, ' '))
  .min(1)
  .max(64)
  .refine((value) => !value.includes('\0'), 'Invalid null character.')
const terms = z
  .array(keyword)
  .max(12)
  .overwrite((values) => [...new Set(values)])
export const keywordSchema = z.strictObject({
  en: terms,
  'zh-TW': terms,
  'zh-CN': terms,
  ja: terms,
})

export const analysisSchema = z.object({
  description: z.string().trim().min(1),
  text: z.string(),
  characters: z.array(z.string()),
  characterIds: z.array(z.uuid().nullable()).optional(),
  variantIds: z.array(z.uuid().nullable()).optional(),
  actions: z.array(z.string()),
  emotions: z.array(z.string()),
  intent: z.array(z.string()),
  tags: z.array(z.string()),
  motion: z.string().nullable(),
  // Older revisions and drafts predate multilingual search.
  keywords: keywordSchema.optional(),
})

export const visualAnalysisSchema = analysisSchema
  .omit({ characterIds: true, variantIds: true })
  .extend({
    characters: z.array(z.object({ species: z.string(), candidate: z.number().int().nullable() })),
    keywords: keywordSchema,
  })
export const variantAnalysisSchema = visualAnalysisSchema.extend({
  characters: z.array(
    visualAnalysisSchema.shape.characters.element.extend({ variant: z.number().int().nullable() }),
  ),
})
export const setAnalysisSchema = visualAnalysisSchema.extend({
  setContext: z.string().trim().min(1).max(500),
})

export const decisionSchema = z.object({
  calls: z.array(toolSchema),
  ids: z.array(z.string()),
  relatedIds: z.array(z.string()),
  clarification: z.string().nullable(),
})

const constraints = z.object({
  subject: z.string().max(320),
  motion: z.enum(['any', 'animated', 'static']),
})
export const privateDecisionSchema = decisionSchema.extend({ constraints })
export type SearchConstraints = z.infer<typeof constraints>

export type Analysis = z.infer<typeof analysisSchema>
type IdentityHint = { name: string; context: string }
export type AnalysisContext = {
  sets: (IdentityHint & { source?: 'pending' | 'auto' | 'manual' })[]
  collections: IdentityHint[]
  candidates?: (CharacterDetails & { id: string; name: string; variants?: Variant[] })[]
  generate?: { name: string; samples: Buffer[] }
}
type Decision = Omit<z.infer<typeof decisionSchema>, 'relatedIds'> & {
  constraints?: SearchConstraints
}
export type Measured<T> = { value: T; inputTokens?: number; outputTokens?: number }
export type Turn = {
  query: string
  constraints?: SearchConstraints
  collections?: IdentityHint[]
  characters?: { name: string; aliases: string[]; species: string }[]
  remaining: number
  history: (z.infer<typeof toolSchema> & {
    status: 'ok' | 'error'
    results: { id: string; text: string; description: string; evidence?: string }[]
  })[]
}
export type Provider = {
  draftCharacter?(name: string, collections: IdentityHint[]): Promise<Measured<CharacterDetails>>
  analyze(
    images: Buffer[],
    context?: AnalysisContext,
  ): Promise<Measured<Analysis> & { setContext?: string }>
  embed(text: string, signal?: AbortSignal): Promise<Measured<number[]>>
  decide(turn: Turn, signal?: AbortSignal): Promise<Measured<Decision>>
}

// Reject wrong-sized, non-finite or all-zero vectors before they reach pgvector.
export function isEmbedding(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length === dimensions &&
    value.every(Number.isFinite) &&
    value.some(Boolean)
  )
}
