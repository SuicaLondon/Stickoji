import { previewAccess } from './platform/dashboard-access.js'
import { createRuntimePool } from './platform/db.js'
import type { Pool } from 'pg'
import { createRuntime } from './bootstrap.js'
import { createAssets } from './catalog/sticker-assets.js'
import { AssetUnavailable } from './contracts/asset-storage.js'
import type { AccessOptions } from './services/access.js'

async function unavailable(): Promise<never> {
  throw new Error('Inference is disabled in preview.')
}

export function createPreview(db: Pool, access: AccessOptions) {
  const assets = createAssets({
    async read() {
      throw new AssetUnavailable('Private media is unavailable in preview.')
    },
  })
  const provider = { analyze: unavailable, embed: unavailable, decide: unavailable }
  const { app } = createRuntime(db, assets, provider, undefined, { ...access, preview: true })

  return (request: Request) => {
    const url = new URL(request.url)
    if (!url.pathname.startsWith('/api/')) return new Response(null, { status: 404 })
    url.pathname = url.pathname.slice('/api'.length)
    return app.fetch(new Request(url, request))
  }
}

let handle: ReturnType<typeof createPreview> | undefined

// Reuse the pool across warm requests. Do not start the local listener, worker or bot.
export default {
  fetch(request: Request) {
    if (!handle) {
      try {
        const access = previewAccess(process.env)
        handle = createPreview(createRuntimePool(process.env), access)
      } catch {
        return Response.json(
          { error: 'Preview configuration is incomplete.' },
          { status: 503, headers: { 'Cache-Control': 'no-store' } },
        )
      }
    }
    return handle(request)
  },
}
