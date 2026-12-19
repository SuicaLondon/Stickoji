import { hostedDashboardAccess, type HostedDashboardAccess } from './platform/dashboard-access.js'
import { createRuntimePool } from './platform/db.js'
import type { Pool } from 'pg'
import { createRuntime } from './bootstrap.js'
import { createAssets } from './catalog/sticker-assets.js'
import { AssetUnavailable, type AssetStorage } from './contracts/asset-storage.js'
import { createPublishedFileLookup } from './repositories/media-store.js'
import { createTelegramAssetStorage } from './services/telegram-assets.js'

async function unavailable(): Promise<never> {
  throw new Error('Inference is disabled on the hosted dashboard.')
}

const unavailableMedia = {
  async read(): Promise<never> {
    throw new AssetUnavailable('Sticker media is unavailable.')
  },
}

export function createReadOnlyDashboard(db: Pool, options: HostedDashboardAccess) {
  const { downloadSticker, ...access } = options
  let storage: AssetStorage = unavailableMedia
  if (downloadSticker) {
    storage = createTelegramAssetStorage(
      createPublishedFileLookup(db),
      { downloadSticker },
      unavailableMedia,
    )
  }
  const assets = createAssets(storage)
  const provider = { analyze: unavailable, embed: unavailable, decide: unavailable }
  const { app } = createRuntime(db, assets, provider, undefined, { ...access, preview: true })

  return (request: Request) => {
    const url = new URL(request.url)
    if (!url.pathname.startsWith('/api/')) return new Response(null, { status: 404 })
    url.pathname = url.pathname.slice('/api'.length)
    return app.fetch(new Request(url, request))
  }
}

let handle: ReturnType<typeof createReadOnlyDashboard> | undefined

// Reuse the pool across warm requests. Do not start the local listener, worker or bot.
export default {
  fetch(request: Request) {
    if (!handle) {
      try {
        const access = hostedDashboardAccess(process.env)
        handle = createReadOnlyDashboard(createRuntimePool(process.env), access)
      } catch {
        return Response.json(
          { error: 'Dashboard configuration is incomplete.' },
          { status: 503, headers: { 'Cache-Control': 'no-store' } },
        )
      }
    }
    return handle(request)
  },
}
