import { PollingQueueClient } from '@vercel/queue'

export const jobs = 'sticko-probe-jobs'
export const receipts = 'sticko-probe-receipts'
export const region = 'sin1'
export const queue = new PollingQueueClient({ region })
export const retentionSeconds = 300

export async function start() {
  const submissions = []
  for (const job of ['normal', 'retry', 'normal']) {
    const { messageId } = await queue.send(
      jobs,
      { job },
      {
        idempotencyKey: 'probe-' + job,
        retentionSeconds,
      },
    )
    submissions.push({ job, messageId })
  }
  return submissions
}

export async function results() {
  const events: unknown[] = []
  await queue.receive(
    receipts,
    'probe-results',
    (receipt) => {
      events.push(receipt)
    },
    { limit: 10 },
  )
  return events
}
