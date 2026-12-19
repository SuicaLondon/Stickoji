import { createHash } from 'node:crypto'
import { start, results } from '../apps/api/src/platform/queue-probe.js'

// Only the operator who generated this short-lived probe can start it or read its receipts.
const fingerprint = 'adfad9ee8203806e48899f5d3b0cf46cf38c0db5200b9082fcbe5515856a8e86'
const expires = Date.parse('2026-12-19T18:07:22.730Z')

export default {
  async fetch(request: Request) {
    const supplied = request.headers.get('authorization') ?? ''
    const digest = createHash('sha256').update(supplied).digest('hex')
    if (digest !== fingerprint || Date.now() >= expires) return new Response(null, { status: 404 })
    if (request.method !== 'POST') return new Response(null, { status: 405 })
    const action = new URL(request.url).searchParams.get('action')
    try {
      if (action === 'start') return Response.json({ submissions: await start() }, { status: 202 })
      if (action === 'results') return Response.json({ events: await results() })
      return new Response(null, { status: 400 })
    } catch (error) {
      return Response.json(
        { error: error instanceof Error ? error.name : 'Queue unavailable' },
        { status: 503 },
      )
    }
  },
}
