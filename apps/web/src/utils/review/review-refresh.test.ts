import { QueryClient } from '@tanstack/react-query'
import { expect, it } from 'vitest'
import { ApiError } from '../../api/client'
import { keys } from '../../api/query-keys'
import { failureOf, outcomeOf, refreshAfter, type ReviewOutcome } from './review-refresh'

// Twenty stickers' histories cached, as the library keeps them, with one open review.
function cached() {
  const client = new QueryClient()
  const ids = Array.from({ length: 20 }, (_, index) => `s${index}`)
  for (const id of ids) client.setQueryData([...keys.history, id, `r-${id}`], [])
  client.setQueryData([...keys.reviews, 's0'], [])
  client.setQueryData([...keys.reviews, 's1'], [])
  client.setQueryData(keys.stickers, { cursor: 'initial', items: [] })
  client.setQueryData(keys.jobs, { cursor: 'initial', items: [] })
  return client
}

async function invalidated(outcome: ReviewOutcome) {
  const client = cached()
  await Promise.all(
    refreshAfter('s0', outcome).map((queryKey) => client.invalidateQueries({ queryKey })),
  )
  return client
    .getQueryCache()
    .getAll()
    .filter((query) => query.state.isInvalidated)
    .map((query) => query.queryKey)
}

it('refreshes only the reviewed sticker after a publication', async () => {
  const stale = await invalidated('published')
  expect(stale).toContainEqual([...keys.history, 's0', 'r-s0'])
  expect(stale.filter((key) => key[0] === keys.history[0])).toHaveLength(1)
  expect(stale).toContainEqual([...keys.reviews, 's0'])
  expect(stale).not.toContainEqual([...keys.reviews, 's1'])
  expect(stale).toContainEqual(keys.stickers)
})

it('leaves histories alone when nothing is published yet', async () => {
  for (const outcome of ['saved', 'queued'] as const) {
    const stale = await invalidated(outcome)
    expect(stale.filter((key) => key[0] === keys.history[0])).toEqual([])
    expect(stale).not.toContainEqual(keys.stickers)
    expect(stale).toContainEqual([...keys.reviews, 's0'])
    expect(stale).toContainEqual(keys.jobs)
  }
})

it('refreshes nothing after a refusal, and the sticker after a conflict', async () => {
  expect(await invalidated('refused')).toEqual([])
  const stale = await invalidated('stale')
  expect(stale.filter((key) => key[0] === keys.history[0])).toEqual([
    [...keys.history, 's0', 'r-s0'],
  ])
  expect(stale).toContainEqual(keys.stickers)
})

it('reads how a request ended', () => {
  expect(outcomeOf(undefined, 'review')).toBe('saved')
  expect(outcomeOf('keep', 'completed')).toBe('queued')
  expect(outcomeOf('accept', 'queued')).toBe('queued')
  expect(outcomeOf('merge', 'completed')).toBe('published')
  expect(failureOf(new ApiError(409, 'stale'))).toBe('stale')
  expect(failureOf(new ApiError(502, 'Analysis queue unavailable.'))).toBe('stale')
  expect(failureOf(new ApiError(502, 'Sticker unavailable.'))).toBe('refused')
  expect(failureOf(new ApiError(400, 'invalid'))).toBe('refused')
  expect(failureOf(new Error('offline'))).toBe('refused')
})
