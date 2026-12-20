import { hostedDashboardAccess, type HostedDashboardAccess } from './platform/dashboard-access.js'
import { createRuntimePool } from './platform/db.js'
import type { Pool } from 'pg'
import { createRuntime } from './bootstrap.js'
import { createAssets } from './catalog/sticker-assets.js'
import { AssetUnavailable } from './contracts/asset-storage.js'
import { sendAnalysis } from './platform/analysis-queue.js'
import { provider } from './platform/provider.js'

async function unavailable(): Promise<never> {
  throw new Error('Inference is disabled on the hosted dashboard.')
}

const unavailableMedia = {
  async read(): Promise<never> {
    throw new AssetUnavailable('Sticker media is unavailable.')
  },
}

export function createHostedDashboard(
  db: Pool,
  options: HostedDashboardAccess,
  send?: (jobId: string) => Promise<void>,
) {
  const { telegram, openAI, ...access } = options
  if (telegram && access.hosted === 'production') access.sendAnalysis = send
  const imports = telegram && { ...telegram, analysisEnabled: Boolean(access.sendAnalysis) }
  const assets = createAssets(unavailableMedia)
  const disabled = { analyze: unavailable, embed: unavailable, decide: unavailable }
  const interactive = access.hosted === 'production' && access.sendAnalysis
  const { app } = createRuntime(
    db,
    assets,
    interactive ? provider : disabled,
    imports,
    access,
    openAI,
  )

  return (request: Request) => {
    const url = new URL(request.url)
    if (!url.pathname.startsWith('/api/')) return new Response(null, { status: 404 })
    url.pathname = url.pathname.slice('/api'.length)
    return app.fetch(new Request(url, request))
  }
}

let handle: ReturnType<typeof createHostedDashboard> | undefined

// Reuse the pool across warm requests. Do not start the local listener, worker or bot.
export default {
  fetch(request: Request) {
    if (!handle) {
      try {
        const access = hostedDashboardAccess(process.env)
        let send
        if (access.hosted === 'production') send = sendAnalysis
        handle = createHostedDashboard(createRuntimePool(process.env), access, send)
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
