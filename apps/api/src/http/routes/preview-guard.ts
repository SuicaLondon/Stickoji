import type { MiddlewareHandler } from 'hono'
import { searchRequest } from '../../search/contracts.js'

// Session creation and logout have already been handled. Never enqueue work in a preview.
const reads = new Set(['/scope', '/stickers/history', '/stickers/reviews', '/analysis/preview'])

export const previewGuard: MiddlewareHandler = async (c, next) => {
  if (c.req.method === 'GET' || c.req.method === 'HEAD') {
    // No persistent stream on a request-scoped function. 204 stops EventSource retries.
    if (c.req.path === '/jobs/events') return c.body(null, 204)
    return next()
  }
  if (c.req.method === 'POST') {
    if (reads.has(c.req.path)) return next()
    if (c.req.path === '/search') {
      const body = await c.req.json().catch(() => null)
      const mode = searchRequest.shape.mode.safeParse(body?.mode)
      if (!mode.success) return c.json({ error: 'Invalid search request.' }, 400)
      if (mode.data === 'text' || mode.data === 'description') return next()
    }
  }
  return c.json({ error: 'This preview allows catalog reads and keyword search only.' }, 403)
}
