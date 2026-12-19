import type { OpenAPIHono } from '@hono/zod-openapi'
import { AssetUnavailable } from '../contracts/asset-storage.js'

export type DatabaseError = (error: Error) => 'duplicate' | 'missing-reference' | undefined

export function registerMiddleware(
  app: OpenAPIHono,
  databaseError: DatabaseError,
  previewOrigin?: string,
) {
  app.use('*', async (c, next) => {
    const url = new URL(c.req.url)
    const origin = c.req.header('origin')
    let allowed = ['127.0.0.1', 'localhost'].includes(url.hostname)
    if (previewOrigin) allowed = url.origin === previewOrigin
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
