import { useState } from 'react'
import {
  choose,
  chooseAll,
  correct,
  discardCorrection,
  emptyDraft,
  startCorrection,
  type ReviewDraft,
  type ReviewField,
  type ReviewValues,
  type Source,
  type Version,
} from '../../utils/review/review-fields'

// The admin's choices for one review. They start over when the review or its base changes, such
// as after a refresh finds that another tab decided it, and stay through any other refresh.
export function useReviewDraft(key: string) {
  const [state, setState] = useState({ key, draft: emptyDraft })
  let draft = state.draft
  if (state.key !== key) {
    draft = emptyDraft
    setState({ key, draft })
  }
  const update = (change: (current: ReviewDraft) => ReviewDraft) =>
    setState((current) => ({ key: current.key, draft: change(current.draft) }))
  return {
    draft,
    choose: (field: ReviewField, source: Source) =>
      update((current) => choose(current, field, source)),
    chooseAll: (version: Version) => update((current) => chooseAll(current, version)),
    start: <F extends ReviewField>(field: F, from: Version, value: ReviewValues[F]) =>
      update((current) => startCorrection(current, field, from, value)),
    correct: <F extends ReviewField>(field: F, value: ReviewValues[F]) =>
      update((current) => correct(current, field, value)),
    typeSubject: (subject: string) => update((current) => ({ ...current, subject })),
    discard: (field: ReviewField) => update((current) => discardCorrection(current, field)),
  }
}

export type ReviewDraftState = ReturnType<typeof useReviewDraft>
