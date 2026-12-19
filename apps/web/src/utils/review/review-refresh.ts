import type { QueryKey } from '@tanstack/react-query'
import { ApiError, isQueueUnavailable } from '../../api/client'
import { keys } from '../../api/query-keys'

export const isConflict = (error: unknown) => error instanceof ApiError && error.status === 409

// How a review request ended: a decision or a saved correction the API accepted, published at once
// when it reused the embedding; a conflict with a newer job or another tab; or a refusal that
// changed nothing.
export type ReviewOutcome = 'saved' | 'queued' | 'published' | 'stale' | 'refused'

export function outcomeOf(action: string | undefined, jobState: string): ReviewOutcome {
  if (action === undefined) return 'saved'
  if (action !== 'keep' && jobState === 'completed') return 'published'
  return 'queued'
}

export function failureOf(error: unknown): ReviewOutcome {
  // The decision may be saved even if the queue did not acknowledge delivery.
  if (isConflict(error) || isQueueUnavailable(error)) return 'stale'
  return 'refused'
}

// The queries one review request changes, all of them the one sticker's. Every accepted request
// changes its proposals and its job. A publication changes its active revision, and a conflict
// may have, so both refresh it. A queued embedding publishes later, through the queue's own sync.
export function refreshAfter(stickerId: string, outcome: ReviewOutcome): QueryKey[] {
  const own: QueryKey[] = [[...keys.reviews, stickerId], keys.jobs]
  if (outcome === 'refused') return []
  if (outcome === 'published' || outcome === 'stale')
    return [...own, keys.stickers, [...keys.history, stickerId]]
  return own
}
