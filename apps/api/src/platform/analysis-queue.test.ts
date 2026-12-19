import { randomUUID } from 'node:crypto'
import { send } from '@vercel/queue'
import { expect, it, vi } from 'vitest'
import { createJobConsumer } from '../services/hosted-analysis.js'
import { analysisTopic, sendAnalysis } from './analysis-queue.js'

vi.mock('@vercel/queue', () => ({ send: vi.fn() }))

it('sends only a job ID and gives a later review decision its own delivery key', async () => {
  const jobId = randomUUID()
  await sendAnalysis(jobId)
  await sendAnalysis(jobId)
  const calls = vi.mocked(send).mock.calls
  expect(calls.map(([topic, data]) => [topic, data])).toEqual([
    [analysisTopic, { jobId }],
    [analysisTopic, { jobId }],
  ])
  expect(calls[0][2]?.idempotencyKey).toBeTruthy()
  expect(calls[1][2]?.idempotencyKey).not.toBe(calls[0][2]?.idempotencyKey)
})

it('defers delivery to the outstanding lease instead of starting another request', async () => {
  const runNext = vi.fn(async () => false)
  const deliveryState = vi.fn(async () => ({ state: 'running' as const, delaySeconds: 54 }))
  const consume = createJobConsumer({ runNext }, { deliveryState })
  const id = randomUUID()
  await expect(consume(id)).rejects.toMatchObject({ delaySeconds: 54 })
  expect(runNext).toHaveBeenCalledExactlyOnceWith(id)
  expect(deliveryState).toHaveBeenCalledExactlyOnceWith(id)
})
