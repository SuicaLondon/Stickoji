import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query'
import { useEffect } from 'react'
import { post } from '../../api/client'
import { keys } from '../../api/query-keys'
import type { PostBody, PostResponse } from '../../types/api'
import {
  failureOf,
  outcomeOf,
  refreshAfter,
  type ReviewOutcome,
} from '../../utils/review/review-refresh'
import { useReliableCallbacks } from '../app/use-action'

export type Review = PostResponse<'/stickers/reviews'>[number]
export type ReviewRequest = PostBody<'/stickers/reviews/decide'>
export type CorrectionRequest = PostBody<'/stickers/reviews/edit'>

// The sticker's proposals, newest first. The one waiting for a decision has none yet.
export const useReviews = (stickerId: string) =>
  useQuery({
    queryKey: [...keys.reviews, stickerId],
    queryFn: () => post('/stickers/reviews', { id: stickerId }),
  })

type ReviewInput = { stickerId: string; action?: string }

// The refresh after a request can be slow or fail, so onAccepted runs as soon as the API has it.
type Sent<Input> = { input: Input; onAccepted: () => void }

// Another admin may have renamed a collection or changed its members during review.
// Recheck cached results once at publication. Pending reads and failed reads keep their
// normal loading and manual retry behavior.
export function useRefreshPublishedReach(published: boolean) {
  const client = useQueryClient()
  useEffect(() => {
    if (!published) return
    for (const queryKey of [keys.collections, keys.scope]) {
      void client.refetchQueries(
        { queryKey, type: 'active', predicate: (query) => query.state.status === 'success' },
        { cancelRefetch: false },
      )
    }
  }, [client, published])
}

// A review request that refreshes only what it changed for its sticker, so the library's other
// histories stay cached. A refusal refreshes nothing, except a conflict, which shows what changed.
function useReviewAction<Input extends ReviewInput, Output extends { state: string }>(
  run: (input: Input) => Promise<Output>,
) {
  const client = useQueryClient()
  const refresh = (input: Input, outcome: ReviewOutcome) =>
    Promise.all(
      refreshAfter(input.stickerId, outcome).map((queryKey: QueryKey) =>
        client.invalidateQueries({ queryKey }),
      ),
    )
  return useReliableCallbacks(
    useMutation({
      mutationFn: ({ input }: Sent<Input>) => run(input),
      onSuccess: (job, { input, onAccepted }) => {
        onAccepted()
        return refresh(input, outcomeOf(input.action, job.state))
      },
      onError: (error, { input }) => refresh(input, failureOf(error)),
    }),
  )
}

export const useDecideReview = () =>
  useReviewAction((input: ReviewRequest) => post('/stickers/reviews/decide', input))

export const useSaveCorrection = () =>
  useReviewAction((input: CorrectionRequest) => post('/stickers/reviews/edit', input))
