import type { MiddlewareHandler } from 'hono'
import { dashboardRole } from '../../platform/audit-actor.js'
import { analysisBatchConfirm, validHostedSelection } from '../../catalog/analysis-batch.js'
import { searchRequest } from '../../search/contracts.js'
import type { AccessOptions } from '../../services/access.js'

const reads = new Set([
  '/scope',
  '/jobs/sync',
  '/stickers/sync',
  '/stickers/history',
  '/stickers/reviews',
  '/analysis/preview',
])

// Access to new endpoints stays with owners until explicitly granted.
const adminReads = new Set([
  '/stickers',
  '/sets',
  '/collections',
  '/scope',
  '/characters',
  '/characters/bindings',
  '/characters/unidentified',
  '/jobs',
])
const adminMedia = /^\/assets\/[a-f0-9]{64}(?:\/preview)?$/
const ownerActions = new Set([
  '/admins/invitations/create',
  '/admins/invitations/revoke',
  '/admins/revoke',
  '/openai-keys/add',
  '/openai-keys/update',
  '/openai-keys/delete',
  '/openai-keys/test',
  '/settings',
  '/usage/reconcile',
])
const ownerInference = new Set(['/characters/draft/preview', '/characters/draft', '/search'])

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
    const owner = dashboardRole() === 'owner'
    if (c.req.method === 'GET' || c.req.method === 'HEAD') {
      // No persistent stream on a request-scoped function. 204 stops EventSource retries.
      if (c.req.path === '/jobs/events') return c.body(null, 204)
      if (owner || adminReads.has(c.req.path) || adminMedia.test(c.req.path)) return next()
      return c.json({ error: 'Owner access required.' }, 403)
    }
    if (c.req.method === 'POST') {
      if (reads.has(c.req.path)) return next()
      if (owner && environment === 'production' && ownerActions.has(c.req.path)) return next()
      if (environment === 'production' && catalogEdits.has(c.req.path)) return next()
      if (environment === 'production' && hostedAnalysis) {
        if (owner && ownerInference.has(c.req.path)) return next()
        if (c.req.path === '/jobs/retry' || c.req.path === '/jobs/retry-batch') return next()
        if (c.req.path === '/stickers/reviews/decide' || c.req.path === '/stickers/reviews/edit')
          return next()
        if (c.req.path === '/analysis/confirm') {
          const input = analysisBatchConfirm.safeParse(await c.req.json().catch(() => null))
          if (!input.success) return c.json({ error: 'Invalid analysis selection.' }, 400)
          if (validHostedSelection(input.data)) return next()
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
