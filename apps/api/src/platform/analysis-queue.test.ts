import { randomUUID } from 'node:crypto'
import { ForbiddenError, InternalServerError, send, TooManyRequestsError } from '@vercel/queue'
import { beforeEach, expect, it, vi } from 'vitest'
import { createJobConsumer } from '../services/hosted-analysis.js'
import { analysisTopic, sendAnalysis } from './analysis-queue.js'

vi.mock(import('@vercel/queue'), async (original) => ({ ...(await original()), send: vi.fn() }))

beforeEach(() => {
  vi.mocked(send).mockReset()
})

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

it.each([
  new InternalServerError(),
  new TypeError('fetch failed', { cause: new Error('connection reset') }),
  new TooManyRequestsError('slow down', 0),
])('recovers a transient %s with the original delivery key', async (error) => {
  const jobId = randomUUID()
  const publish = vi.mocked(send).mockRejectedValueOnce(error)
  await sendAnalysis(jobId)
  expect(publish).toHaveBeenCalledTimes(2)
  expect(publish.mock.calls[1]).toEqual(publish.mock.calls[0])
  expect(publish.mock.calls[0][2]?.idempotencyKey).toBeTruthy()
})

it.each([new ForbiddenError(), new TooManyRequestsError('wait', 60), new Error('unknown')])(
  'leaves %s for explicit recovery',
  async (error) => {
    vi.mocked(send).mockRejectedValueOnce(error)
    await expect(sendAnalysis(randomUUID())).rejects.toBe(error)
    expect(send).toHaveBeenCalledTimes(1)
  },
)

it('reports a persistent delivery failure after one retry', async () => {
  const error = new InternalServerError()
  vi.mocked(send).mockRejectedValue(error)
  await expect(sendAnalysis(randomUUID())).rejects.toBe(error)
  expect(send).toHaveBeenCalledTimes(2)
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
