import { useState } from 'react'
import {
  choose,
  chooseAll,
  correct,
  discardCorrection,
  draftFrom,
  emptyDraft,
  startCorrection,
  typedEdits,
  typeSubject,
  type ReviewDraft,
  type ReviewField,
  type ReviewValues,
  type Source,
  type TypedEdits,
  type Version,
} from '../../utils/review/review-fields'

// The versions a draft chooses between. The key names the review and its base.
export type DraftVersions = {
  key: string
  base: ReviewValues
  candidate: ReviewValues | undefined
}

// The admin's choices for one review. They start over when the review or its base changes, such
// as after a refresh finds that another tab decided it, and stay through any other refresh. What
// the admin typed does not go with them: unless the API accepted it or the new versions say the
// same, it waits as `earlier` until they use it in the new review or discard it. `versions` is
// missing while there is nothing to choose, such as during a job.
export function useReviewDraft(
  versions: DraftVersions | undefined,
  accepted: ReviewDraft | undefined,
) {
  const [state, setState] = useState<{ versions?: DraftVersions; draft: ReviewDraft }>({
    draft: emptyDraft,
  })
  let { draft } = state
  let earlier: TypedEdits | undefined
  if (state.versions?.key !== versions?.key) {
    if (state.versions && draft !== accepted)
      earlier = typedEdits(state.versions.base, state.versions.candidate, draft)
    if (versions && earlier) earlier = typedEdits(versions.base, versions.candidate, earlier)
    draft = emptyDraft
    if (versions && !earlier) setState({ versions, draft })
  }
  const update = (change: (current: ReviewDraft) => ReviewDraft) =>
    setState((current) => ({ ...current, draft: change(current.draft) }))
  return {
    draft,
    earlier,
    applyEarlier: () => {
      if (versions && earlier)
        setState({ versions, draft: draftFrom(earlier, versions.base, versions.candidate) })
    },
    discardEarlier: () => update(() => emptyDraft),
    choose: (field: ReviewField, source: Source) =>
      update((current) => choose(current, field, source)),
    chooseAll: (version: Version) => update((current) => chooseAll(current, version)),
    start: <F extends ReviewField>(field: F, from: Version, value: ReviewValues[F]) =>
      update((current) => startCorrection(current, field, from, value)),
    correct: <F extends ReviewField>(field: F, value: ReviewValues[F]) =>
      update((current) => correct(current, field, value)),
    typeSubject: (subject: string) => update((current) => typeSubject(current, subject)),
    discard: (field: ReviewField) => update((current) => discardCorrection(current, field)),
  }
}

export type ReviewDraftState = ReturnType<typeof useReviewDraft>
