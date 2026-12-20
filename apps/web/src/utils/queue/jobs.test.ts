import { expect, it } from 'vitest'
import { job, sticker } from '../../testing/fixtures'
import { countJobs, hasPendingJobs, isOpen, latestJobs, sameIds } from './jobs'

it('refreshes membership on sticker additions, removals and replacements but not new revisions', () => {
  const original = [sticker('a'), sticker('b')]
  expect(sameIds(original, [sticker('a', { active_revision: 'new' }), sticker('b')])).toBe(true)
  expect(sameIds(original, [...original, sticker('c')])).toBe(false)
  expect(sameIds(original, [sticker('a')])).toBe(false)
  expect(sameIds(original, [sticker('a'), sticker('c')])).toBe(false)
})

it('detects a replacement even when the number of jobs in review stays the same', () => {
  expect(sameIds([job('1', { state: 'review' })], [job('2', { state: 'review' })])).toBe(false)
})

it('refreshes usage when a different attempt of the same job becomes held', () => {
  const held = job('1', { state: 'held', attempt_id: 'first' })
  expect(sameIds([held], [{ ...held, attempt_id: 'second' }])).toBe(false)
})

it('counts jobs for every queue filter', () => {
  const jobs = [job('1'), job('2', { state: 'failed' }), job('3', { state: 'failed' })]
  expect(countJobs(jobs)).toEqual({
    all: 3,
    queued: 1,
    running: 0,
    paused: 0,
    held: 0,
    review: 0,
    failed: 2,
    completed: 0,
  })
})

it('keeps the newest job of each sticker, as listed first by the API', () => {
  const newest = job('new', { sticker_id: 'a' })
  const latest = latestJobs([
    newest,
    job('old', { sticker_id: 'a' }),
    job('b', { sticker_id: 'b' }),
  ])
  expect(latest.get('a')).toBe(newest)
  expect(latest.size).toBe(2)
})

it('keeps a job open until it completes', () => {
  expect(isOpen(job('1', { state: 'failed' }))).toBe(true)
  expect(isOpen(job('1', { state: 'completed' }))).toBe(false)
  expect(isOpen(undefined)).toBe(false)
})

it('polls quickly only while a job is queued or running', () => {
  expect(hasPendingJobs([job('1', { state: 'running' })])).toBe(true)
  expect(hasPendingJobs([job('1', { state: 'paused' })])).toBe(false)
  expect(hasPendingJobs([job('1', { state: 'review' })])).toBe(false)
  expect(hasPendingJobs()).toBe(false)
})
