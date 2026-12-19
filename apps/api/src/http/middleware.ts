import type { OpenAPIHono } from '@hono/zod-openapi'
import { RevokedGrant } from '../platform/audit-actor.js'
import { AssetUnavailable } from '../contracts/asset-storage.js'
import { QueueUnavailable } from '../services/hosted-analysis.js'

export type DatabaseError = (error: Error) => 'duplicate' | 'missing-reference' | undefined

export function registerMiddleware(
  app: OpenAPIHono,
  databaseError: DatabaseError,
  hostedOrigin?: string,
) {
  app.use('*', async (c, next) => {
    const url = new URL(c.req.url)
    const origin = c.req.header('origin')
    let allowed = ['127.0.0.1', 'localhost'].includes(url.hostname)
    if (hostedOrigin) allowed = url.origin === hostedOrigin
    if (!allowed || (origin && origin !== url.origin)) {
      return c.json({ error: 'Origin not allowed.' }, 403)
    }
    c.header('X-Content-Type-Options', 'nosniff')
    c.header(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'",
    )
    await next()
  })

  app.onError((error, c) => {
    if (error instanceof RevokedGrant) return c.json({ error: 'Access revoked.' }, 403)
    if (error instanceof QueueUnavailable)
      return c.json({ error: 'Analysis queue unavailable. Check the queue before retrying.' }, 502)
    if (error instanceof AssetUnavailable) {
      return c.json({ error: 'Sticker unavailable. Try again later.' }, 502)
    }
    const kind = databaseError(error)
    if (kind === 'duplicate') return c.json({ error: 'Name already exists.' }, 409)
    if (kind === 'missing-reference' || ('code' in error && error.code === 'ENOENT')) {
      return c.json({ error: 'Referenced record not found.' }, 404)
    }
    return c.json({ error: 'Request failed. Check local services and retry.' }, 500)
  })
}
