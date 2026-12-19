import { z } from 'zod'

export const toolSchema = z
  .object({
    mode: z.enum(['text', 'description', 'vector', 'character']),
    query: z.string().trim().min(1).max(256),
  })
  .strict()

export const selection = z.object({ collections: z.array(z.uuid()).max(200) })

export const searchModes = ['text', 'description', 'vector', 'agent'] as const
const modeSchema = z.enum(searchModes)
const resultSchema = z.object({
  id: z.string(),
  text: z.string(),
  description: z.string(),
  score: z.number(),
})
const panelSchema = z.object({
  mode: modeSchema,
  actualMode: modeSchema,
  status: z.enum(['ok', 'fallback', 'error', 'clarify']),
  message: z.string().nullable(),
  results: z.array(resultSchema),
  elapsedMs: z.number(),
  providerCalls: z.number(),
  inputTokens: z.number().nullable(),
  outputTokens: z.number().nullable(),
  costMicros: z.number().nullable(),
  toolLimit: z.number(),
  tools: z.array(toolSchema.extend({ status: z.enum(['ok', 'error']), count: z.number() })),
})
export const searchRequest = selection.extend({
  characterIds: z.array(z.uuid()).max(20).optional(),
  query: z.string().trim().min(1).max(512),
  mode: z.enum([...searchModes, 'compare']),
})
export const discoverySchema = z.object({
  selectionRequired: z.boolean(),
  panels: z.array(panelSchema),
})

export type SearchMode = z.infer<typeof modeSchema>
export type Panel = z.infer<typeof panelSchema>
export type SearchRequest = z.output<typeof searchRequest>
export type SearchResult = z.output<typeof resultSchema>
