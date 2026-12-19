import { handleCallback } from '@vercel/queue'
import { jobs, receipts, queue, retentionSeconds } from '../apps/api/src/platform/queue-probe.js'

export default {
  fetch: handleCallback<{ job: string }>(
    async ({ job }, metadata) => {
      if (metadata.topicName !== jobs || (job !== 'normal' && job !== 'retry')) return
      const { messageId, deliveryCount, region } = metadata
      const retry = job === 'retry' && deliveryCount === 1
      let state = 'completed'
      if (retry) state = 'retry-requested'
      await queue.send(
        receipts,
        { job, messageId, deliveryCount, state, region, time: Date.now() },
        { retentionSeconds },
      )
      if (retry) throw new Error('Simulated transient failure')
    },
    { retry: () => ({ afterSeconds: 3 }) },
  ),
}
