import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { scheduleSearchTurnCleanup } from './search-turn-cleanup.js'

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-06-01T23:59:59.000Z'))
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('catches up on startup and runs once per UTC midnight until shutdown', async () => {
  const cleanup = vi.fn(async () => {})
  const stop = new AbortController()
  scheduleSearchTurnCleanup(cleanup, stop.signal)
  await vi.advanceTimersByTimeAsync(999)
  expect(cleanup).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(1)
  expect(cleanup).toHaveBeenCalledTimes(2)
  await vi.advanceTimersByTimeAsync(86_400_000)
  expect(cleanup).toHaveBeenCalledTimes(3)
  stop.abort()
  expect(vi.getTimerCount()).toBe(0)
})

it('retries at the next midnight without exposing database errors', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const cleanup = vi.fn(async () => {}).mockRejectedValueOnce(new Error('private connection data'))
  const stop = new AbortController()
  scheduleSearchTurnCleanup(cleanup, stop.signal)
  await vi.advanceTimersByTimeAsync(1000)
  expect(warn).toHaveBeenCalledOnce()
  expect(warn.mock.calls.flat().join(' ')).not.toContain('private connection data')
  expect(cleanup).toHaveBeenCalledTimes(2)
  stop.abort()
})

it('does not overlap a pending cleanup or schedule another one after shutdown', async () => {
  let release!: () => void
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  const cleanup = vi.fn(() => pending)
  const stop = new AbortController()
  scheduleSearchTurnCleanup(cleanup, stop.signal)
  await vi.advanceTimersByTimeAsync(86_400_000)
  expect(cleanup).toHaveBeenCalledOnce()
  stop.abort()
  release()
  await vi.advanceTimersByTimeAsync(0)
  expect(vi.getTimerCount()).toBe(0)
})
