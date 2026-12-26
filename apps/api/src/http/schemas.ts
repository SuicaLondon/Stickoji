// HTTP schemas and shared feature contracts published in OpenAPI.
import { z } from '@hono/zod-openapi'
import { maxCatalogNameLength } from '../catalog/names.js'
import { analysisSchema } from '../contracts/inference.js'
export { discoverySchema, searchRequest, selection } from '../search/contracts.js'

export const id = z.uuid()
const name = z.string().trim().min(1).max(maxCatalogNameLength)
const context = z.string().trim().max(500)
const named = z.object({ id, name, context: context.optional() })
const tags = z.array(z.string().trim().min(1).max(80)).max(100)
export const none = z.object({})
export const ok = z.object({ ok: z.boolean() })
export const byId = z.object({ id })
export const failure = z.object({ error: z.string() })
export const digestParams = z.object({ digest: z.string().regex(/^[0-9a-f]{64}$/) })
export const binary = z.string().openapi({ format: 'binary' })
const syncCursor = z.string().regex(/^[1-9][0-9]{0,17}$/)
export const syncRequest = z.object({ cursor: syncCursor.optional() }).strict()
export const syncResponse = (item: z.ZodType) =>
  z.object({ cursor: syncCursor, reset: z.boolean(), items: z.array(item) })

// Library and curation
export const newCollection = z.object({ name })
export const collectionSchema = named
export const collectionsSchema = z.array(
  named.extend({
    sets: z.array(id),
    overrides: z.array(z.object({ stickerId: id, mode: z.enum(['include', 'exclude']) })),
  }),
)
export const setsSchema = z.array(
  named.extend({
    stickers: z.array(id),
    contextSource: z.enum(['pending', 'auto', 'manual']).optional(),
  }),
)
export const contextRequest = z.object({ id, context }).strict()
export const stickerSchema = z.object({
  id,
  digest: z.string(),
  format: z.string(),
  moving: z.boolean(),
  active_revision: id.nullable(),
  manual_tags: tags,
})
export const libraryStickerSchema = stickerSchema.extend({
  telegramBacked: z.boolean().optional(),
  summary: analysisSchema.pick({ text: true, description: true, tags: true }).optional(),
})
export const followRequest = z.object({ collectionId: id, setId: id, follow: z.boolean() })
export const membershipRequest = z.object({
  collectionId: id,
  stickerId: id,
  mode: z.enum(['include', 'exclude', 'inherit']),
})
export const scopeSchema = z.object({ selectionRequired: z.boolean(), stickerIds: z.array(id) })
export const tagsRequest = z.object({ id, tags })
export const analyzeRequest = z.object({
  id,
  reanalyze: z.boolean().default(false),
})

// Analysis queue, history, usage and spending controls
export const jobSchema = z.object({
  redeliverable: z.boolean().optional(),
  id: z.uuid(),
  sticker_id: z.uuid(),
  attempt_id: z.uuid().nullable(),
  state: z.enum(['queued', 'running', 'paused', 'held', 'failed', 'review', 'completed']),
  stage: z.enum(['analysis', 'embedding']),
  attempts: z.number().int(),
  error: z.string().nullable(),
  created_at: z.iso.datetime(),
})
// The action is required. A page that sends only the job ID cannot tell a check from a paid retry.
export const retryRequest = z.object({ id, action: z.enum(['retry', 'resume', 'check']) })
export const revisionSchema = z.object({
  id: z.uuid(),
  created_at: z.iso.datetime(),
  model: z.string(),
  prompt_version: z.string(),
  data: analysisSchema,
  embedding_model: z.string(),
  active: z.boolean(),
})
const report = z.array(
  z.object({
    period: z.iso.date(),
    operation: z.enum(['analysis', 'embedding', 'query', 'agent']),
    model: z.string(),
    outcome: z.enum(['pending', 'success', 'uncertain', 'failed']),
    calls: z.number(),
    input_tokens: z.number().nullable(),
    output_tokens: z.number().nullable(),
    cost: z.number().nullable(),
    unknown_costs: z.number(),
    reserved: z.number(),
    latency_ms: z.number().nullable(),
  }),
)
export const usageSchema = z.object({
  daily: report,
  monthly: report,
  held: z.array(
    z.object({
      id: z.uuid(),
      job_id: z.uuid().nullable(),
      keyId: z.string().nullable(),
      operation: z.string(),
      created_at: z.iso.datetime(),
      reserved: z.number(),
    }),
  ),
})
export const settingsSchema = z.object({
  budget: z.int().min(0).max(2147483647),
  toolLimit: z.int().min(1).max(50),
  dailySearchLimit: z.int().min(0).max(1000),
})
export const reconcileRequest = z.object({ id, cost: settingsSchema.shape.budget })
