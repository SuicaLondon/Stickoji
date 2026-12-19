import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query'
import { post } from '../../api/client'
import { keys } from '../../api/query-keys'
import type { PostBody, PostResponse } from '../../types/api'
import {
  failureOf,
  outcomeOf,
  refreshAfter,
  type ReviewOutcome,
} from '../../utils/review/review-refresh'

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
  return useMutation({
    mutationFn: run,
    onSuccess: (job, input) => refresh(input, outcomeOf(input.action, job.state)),
    onError: (error, input) => refresh(input, failureOf(error)),
  })
}

export const useDecideReview = () =>
  useReviewAction((input: ReviewRequest) => post('/stickers/reviews/decide', input))

export const useSaveCorrection = () =>
  useReviewAction((input: CorrectionRequest) => post('/stickers/reviews/edit', input))
