import { createRuntimePool } from './platform/db.js'
import { cleanupPath, webhookPath } from './platform/telegram/webhook.js'
import dashboard from './vercel-preview.js'
import { createHostedBot } from './vercel-telegram.js'

let receive: ReturnType<typeof createHostedBot> | undefined

export default {
  async fetch(request: Request) {
    const path = new URL(request.url).pathname
    if (path !== webhookPath && path !== cleanupPath) return dashboard.fetch(request)
    if (process.env.VERCEL_ENV !== 'production') return new Response(null, { status: 404 })
    try {
      receive ??= createHostedBot(createRuntimePool(process.env), process.env)
      return await receive(request)
    } catch {
      console.warn('Hosted Telegram request unavailable.')
      return new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } })
    }
  },
}
