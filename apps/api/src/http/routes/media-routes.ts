import type { OpenAPIHono, RouteConfig } from '@hono/zod-openapi'
import type { createMediaService } from '../../services/media.js'
import { errorResponses, json } from './json-routes.js'
import * as schema from '../schemas.js'

const digestPattern = /^[a-f0-9]{64}$/

function registerAsset(
  app: OpenAPIHono,
  path: string,
  summary: string,
  responses: RouteConfig['responses'],
  run: (digest: string) => Promise<Response>,
) {
  app.openAPIRegistry.registerPath({
    method: 'get',
    path: path.replace(':digest', '{digest}'),
    summary,
    request: { params: schema.digestParams },
    responses: { ...responses, ...errorResponses },
  })
  app.get(path, async (c) => {
    c.header('Cache-Control', 'no-store')
    const digest = c.req.param('digest') ?? ''
    if (!digestPattern.test(digest)) return c.json({ error: 'Invalid digest.' }, 400)
    const response = await run(digest)
    // Content-addressed URLs are stable. Keep sticker data out of shared caches.
    if (response.ok) c.header('Cache-Control', 'private, max-age=86400, immutable')
    return c.newResponse(response.body, response)
  })
}

export function registerMediaRoutes(
  app: OpenAPIHono,
  media: ReturnType<typeof createMediaService>,
) {
  registerAsset(
    app,
    '/assets/:digest',
    'Read a staged or imported original',
    {
      200: {
        description: 'Original media',
        content: { 'application/octet-stream': { schema: schema.binary } },
      },
    },
    async (digest) => {
      const { bytes, contentType } = await media.original(digest)
      return new Response(new Uint8Array(bytes), { headers: { 'Content-Type': contentType } })
    },
  )
  registerAsset(
    app,
    '/assets/:digest/preview',
    'Render the first frame as PNG without inference',
    {
      200: { description: 'PNG preview', content: { 'image/png': { schema: schema.binary } } },
      422: { description: 'Cannot decode media', content: json(schema.failure) },
    },
    async (digest) => {
      const preview = await media.preview(digest)
      if (!preview.ok) {
        return Response.json(
          { error: 'Cannot render this media. Check the file, FFmpeg and Playwright Chromium.' },
          { status: 422 },
        )
      }
      return new Response(new Uint8Array(preview.value), {
        headers: { 'Content-Type': 'image/png' },
      })
    },
  )
}
