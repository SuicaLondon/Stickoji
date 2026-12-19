import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createJobWorker } from './job-worker.js'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

test('drains on startup and committed work, then stays idle without timers', async () => {
  const stop = new AbortController()
  const runNext = vi.fn(async () => false).mockResolvedValueOnce(true)
  const nextDelay = vi.fn(async () => null)
  const worker = createJobWorker(runNext, nextDelay)
  const listener = vi.fn()
  worker.subscribe(listener)
  const running = worker.run(stop.signal)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(runNext).toHaveBeenCalledTimes(2)
  expect(nextDelay).toHaveBeenCalledTimes(1)
  expect(vi.getTimerCount()).toBe(0)

  const enqueue = worker.afterChange(async () => 'committed')
  runNext.mockResolvedValueOnce(true)
  expect(await enqueue()).toBe('committed')
  await vi.advanceTimersByTimeAsync(60_000)
  expect(runNext).toHaveBeenCalledTimes(4)
  expect(nextDelay).toHaveBeenCalledTimes(2)
  stop.abort()
  await running
  expect(listener).toHaveBeenLastCalledWith('close')
})

test('coalesces commits during scheduling without missing work or keeping an old timer', async () => {
  const stop = new AbortController()
  const runNext = vi.fn(async () => false)
  const nextDelay = vi.fn<() => Promise<number | null>>()
  const worker = createJobWorker(runNext, nextDelay)
  nextDelay
    .mockImplementationOnce(async () => {
      worker.wake()
      worker.wake()
      return 10_000
    })
    .mockResolvedValueOnce(2000)
    .mockResolvedValue(null)
  const running = worker.run(stop.signal)
  await vi.advanceTimersByTimeAsync(1999)
  expect(runNext).toHaveBeenCalledTimes(2)
  await vi.advanceTimersByTimeAsync(1)
  expect(runNext).toHaveBeenCalledTimes(3)
  await vi.advanceTimersByTimeAsync(10_000)
  expect(runNext).toHaveBeenCalledTimes(3)
  stop.abort()
  await running
})

test('a new submission interrupts a monthly wait and shutdown cancels the timer', async () => {
  const stop = new AbortController()
  const runNext = vi.fn(async () => false)
  const worker = createJobWorker(runNext, async () => 31 * 86_400_000)
  const running = worker.run(stop.signal)
  await vi.advanceTimersByTimeAsync(30_000)
  expect(runNext).toHaveBeenCalledTimes(1)
  worker.wake()
  await vi.advanceTimersByTimeAsync(30_000)
  expect(runNext).toHaveBeenCalledTimes(2)
  stop.abort()
  await running
  expect(vi.getTimerCount()).toBe(0)
})

test('backs off after a database outage and recovers without a new submission', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const stop = new AbortController()
  const runNext = vi
    .fn(async () => false)
    .mockRejectedValueOnce(new Error('offline'))
    .mockRejectedValueOnce(new Error('offline'))
  const worker = createJobWorker(runNext, async () => null)
  const running = worker.run(stop.signal)
  await vi.advanceTimersByTimeAsync(2999)
  expect(runNext).toHaveBeenCalledTimes(2)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(runNext).toHaveBeenCalledTimes(3)
  expect(vi.getTimerCount()).toBe(0)
  stop.abort()
  await running
})
