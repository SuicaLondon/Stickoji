import type { OpenAPIHono } from '@hono/zod-openapi'
import { streamSSE } from 'hono/streaming'
import type { createJobWorker } from '../../services/job-worker.js'

export type SubscribeToJobs = ReturnType<typeof createJobWorker>['subscribe']

export function registerJobEvents(app: OpenAPIHono, subscribe: SubscribeToJobs) {
  const path = '/jobs/events'
  app.openAPIRegistry.registerPath({
    method: 'get',
    path,
    summary: 'Subscribe to local queue changes',
    responses: {
      200: {
        description: 'Refresh the job list on connection and after changes.',
        content: { 'text/event-stream': { schema: { type: 'string' } } },
      },
    },
  })
  app.get(path, (c) =>
    streamSSE(c, async (stream) => {
      await new Promise<void>((resolve) => {
        const refresh = () => void stream.writeSSE({ data: 'refresh' })
        const unsubscribe = subscribe((event) => {
          if (event === 'close') return close()
          refresh()
        })
        const stopWatching = c.get('onSessionEnd')?.(close)
        function close() {
          unsubscribe()
          stopWatching?.()
          resolve()
        }
        stream.onAbort(close)
        // Reconcile changes missed before the first connection or during a reconnect.
        refresh()
      })
    }),
  )
}
