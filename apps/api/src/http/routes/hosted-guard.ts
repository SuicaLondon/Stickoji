import type { MiddlewareHandler } from 'hono'
import { analysisBatchConfirm } from '../../catalog/analysis-batch.js'
import { searchRequest } from '../../search/contracts.js'
import type { AccessOptions } from '../../services/access.js'

const reads = new Set(['/scope', '/stickers/history', '/stickers/reviews', '/analysis/preview'])

// Imports never submit analysis jobs.
const catalogEdits = new Set([
  '/imports/telegram/preview',
  '/imports/telegram/confirm',
  '/collections',
  '/collections/context',
  '/collections/set',
  '/collections/sticker',
  '/sets/context',
  '/stickers/tags',
  '/characters',
  '/characters/update',
  '/characters/delete',
  '/characters/variants',
  '/characters/variants/delete',
  '/characters/collection',
  '/characters/stickers',
  '/characters/review',
])

export function hostedGuard(
  environment: NonNullable<AccessOptions['hosted']>,
  hostedAnalysis = false,
): MiddlewareHandler {
  return async (c, next) => {
    if (c.req.method === 'GET' || c.req.method === 'HEAD') {
      // No persistent stream on a request-scoped function. 204 stops EventSource retries.
      if (c.req.path === '/jobs/events') return c.body(null, 204)
      return next()
    }
    if (c.req.method === 'POST') {
      if (reads.has(c.req.path)) return next()
      if (environment === 'production' && catalogEdits.has(c.req.path)) return next()
      if (environment === 'production' && hostedAnalysis) {
        if (c.req.path === '/jobs/retry') return next()
        if (c.req.path === '/stickers/reviews/decide') {
          const decision = await c.req.json().catch(() => null)
          if (!decision?.edits) return next()
        }
        if (c.req.path === '/analysis/confirm') {
          const input = analysisBatchConfirm.safeParse(await c.req.json().catch(() => null))
          if (!input.success) return c.json({ error: 'Invalid analysis selection.' }, 400)
          const { type, id, stickerIds } = input.data
          if (type === 'sticker' && stickerIds.length === 1 && stickerIds[0] === id) return next()
        }
      }
      if (c.req.path === '/search') {
        const body = await c.req.json().catch(() => null)
        const mode = searchRequest.shape.mode.safeParse(body?.mode)
        if (!mode.success) return c.json({ error: 'Invalid search request.' }, 400)
        if (mode.data === 'text' || mode.data === 'description') return next()
      }
    }
    return c.json({ error: 'This action is unavailable on the hosted dashboard.' }, 403)
  }
}
