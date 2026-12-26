import { useState } from 'react'
import { canAnalyzeSticker } from '../../dashboard'
import { useI18n } from '../app/use-i18n'
import { formatList } from '../../utils/i18n/format'
import type { Analysis, Job, Revision, Sticker } from '../../types/api'
import { isOpen } from '../../utils/queue/jobs'
import {
  changedFields,
  correctedFields,
  planOf,
  editsOf,
  invalidFields,
  isEdited,
  leavesOutSubject,
  resultOf,
  reviewFields,
  sourceOf,
  takenFields,
  valuesOf,
  versionOf,
  withProfileNames,
  type Decision,
  type ReviewDraft,
  type ReviewField,
  type ReviewPlan,
  type ReviewValues,
  type TypedEdits,
  type Version,
} from '../../utils/review/review-fields'
import { correctedBy, publishedBy, reusesEmbedding } from '../../utils/review/embedding-reuse'
import { isConflict } from '../../utils/review/review-refresh'
import { combinedRetry, type CombinedRetry } from '../../utils/shared/combined-retry'
import { useCharacterCatalog } from '../characters/use-character-catalog'
import { useStickerMemberships } from '../sticker/use-sticker-memberships'
import { useHistory } from '../sticker/use-stickers'
import { useReviewDraft, type DraftVersions } from './use-review-draft'
import { useDecideReview, useReviews, useSaveCorrection, type Review } from './use-reviews'

// A decision the API accepted, followed until its embedding job publishes it. A keywords-only
// change reuses the current embedding, so its job is already complete.
export type SentDecision = { jobId: string; decision: Decision; reused: boolean }

// What the review sheet shows: the work it is waiting for, the proposal to review, or the
// current version to correct when no proposal waits.
export type ReviewPhase =
  'loading' | 'failed' | 'unanalyzed' | 'busy' | 'review' | 'correct' | 'sent'

function phaseOf({
  sent,
  failed,
  loading,
  review,
  base,
  job,
}: {
  sent: boolean
  failed: boolean
  loading: boolean
  review: Review | undefined
  base: Revision | undefined
  job: Job | undefined
}): ReviewPhase {
  if (sent) return 'sent'
  if (failed) return 'failed'
  if (loading) return 'loading'
  if (review !== undefined && base !== undefined) return 'review'
  if (isOpen(job)) return 'busy'
  if (base !== undefined) return 'correct'
  return 'unanalyzed'
}

// A review of one sticker's analysis: its current version, the proposal waiting for a decision,
// the admin's choices and corrections, and the request that publishes them. Without a
// proposal, corrections to the current version are saved as a new proposal to review.
export function useAnalysisReview(sticker: Sticker, job: Job | undefined) {
  const { messages, locale, t } = useI18n()
  const reviews = useReviews(sticker.id)
  const history = useHistory(sticker.id, sticker.active_revision)
  const decide = useDecideReview()
  const save = useSaveCorrection()
  const catalog = useCharacterCatalog()
  const memberships = useStickerMemberships(sticker)
  const [sent, setSent] = useState<SentDecision>()
  // The choices the API last accepted. Any edit since makes a new draft.
  const [accepted, setAccepted] = useState<ReviewDraft>()
  const revisions = history.data ?? []
  const review = reviews.data?.find((item) => item.decision === null)
  const active = revisions.find((revision) => revision.active)
  const base = revisions.find((revision) => revision.id === review?.baseRevisionId) ?? active
  const failed: CombinedRetry | undefined = combinedRetry(
    [reviews, history].filter((query) => query.data === undefined),
  )
  const phase = phaseOf({
    sent: sent !== undefined,
    failed: failed !== undefined,
    loading: reviews.isPending || history.isPending,
    review,
    base,
    job,
  })

  const current = base?.data ?? emptyAnalysis
  const baseValues = valuesOf(current)
  let proposal: Analysis | undefined
  let candidate: ReviewValues | undefined
  if (phase === 'review' && review !== undefined) {
    proposal = review.candidate
    candidate = valuesOf(proposal)
  }
  const proposed = candidate !== undefined
  let versions: DraftVersions | undefined
  if (phase === 'review' || phase === 'correct')
    versions = { key: [review?.reviewId, base?.id].join(':'), base: baseValues, candidate }
  const drafts = useReviewDraft(versions, accepted)
  const onAccepted = () => setAccepted(drafts.draft)
  const result = resultOf(baseValues, candidate, drafts.draft)
  let changed: ReviewField[] = []
  let taken: ReviewField[] = []
  let plan: ReviewPlan = { recommended: 'keep', publish: undefined }
  if (candidate !== undefined) {
    changed = changedFields(baseValues, candidate)
    taken = takenFields(baseValues, candidate, result)
    plan = planOf(baseValues, candidate, result)
  }
  const nameOf = (id: string) => catalog.entryOf(id)?.character.name
  const collections = memberships.effective.map((collection) => collection.name)
  let names = formatList(collections, locale)
  if (collections.length > 3)
    names = t(messages.review.someCollections, { count: collections.length })
  const corrections = withProfileNames(editsOf(baseValues, undefined, result), nameOf)
  // The request as sent: corrected characters carry their profiles' current names.
  const bodyOf = (chosen: Decision): Decision => {
    if (chosen.action !== 'merge') return chosen
    if (chosen.edits === undefined) return chosen
    return { ...chosen, edits: withProfileNames(chosen.edits, nameOf) }
  }
  // The analysis the admin is about to publish or save, built from the request it sends, so the
  // preview, the cost and the API agree. Without a proposal, saving applies the corrections.
  let published: Analysis | undefined
  if (proposal !== undefined && plan.publish !== undefined)
    published = publishedBy(current, proposal, bodyOf(plan.publish))
  if (proposal === undefined) published = correctedBy(current, corrections)
  const reuses = proposal !== undefined && reusesEmbedding(current, published)

  // What the admin typed for a review that has changed since. A refresh can show their own
  // decision before its answer arrives, so nothing is asked while they send one.
  let earlier: TypedEdits | undefined
  if (!decide.isPending) earlier = drafts.earlier

  function send(chosen: Decision) {
    if (review === undefined) return
    const body = bodyOf(chosen)
    const target = {
      stickerId: sticker.id,
      baseRevisionId: review.baseRevisionId,
      reviewId: review.reviewId,
    }
    decide.mutate(
      { input: { ...target, ...body }, onAccepted },
      {
        onSuccess: (job) =>
          setSent({
            jobId: job.id,
            decision: chosen,
            reused: chosen.action !== 'keep' && job.state === 'completed',
          }),
      },
    )
  }

  return {
    phase,
    readOnly: !canAnalyzeSticker(sticker),
    // Choosing, correcting and deciding wait until earlier corrections are used or discarded.
    earlier,
    editable: canAnalyzeSticker(sticker) && earlier === undefined,
    failed,
    base,
    baseNumber: revisions.length - revisions.findIndex((revision) => revision === base),
    review,
    // The two versions as published and proposed, with keywords missing where a version has none.
    current,
    proposal,
    baseValues,
    candidate,
    result,
    changed,
    unchanged: reviewFields.filter((field) => !changed.includes(field)),
    // Whether keeping is recommended and what the publish button sends, if anything, with whether
    // the API will reuse the current embedding for it. Only the API's answer is certain.
    plan,
    preview: published ?? current,
    reuses,
    taken,
    corrected: correctedFields(baseValues, candidate, result),
    corrections: Object.keys(corrections).length,
    invalid: invalidFields(result),
    leavesOutSubject: leavesOutSubject(drafts.draft, proposed),
    // The collections whose search a publication reaches, named while they are few, kept through
    // the outcome. Until every collection's members load, the reach is unknown rather than empty.
    reach: reachOf(memberships, collections.length, names),
    draft: drafts,
    // Every changed field takes this version, and no correction is chosen.
    isWhole: (version: Version) =>
      changed.length > 0 &&
      changed.every((field) => sourceOf(drafts.draft, field, proposed) === version) &&
      reviewFields.every((field) => sourceOf(drafts.draft, field, proposed) !== 'correction'),
    start: (field: ReviewField) =>
      drafts.start(field, versionOf(drafts.draft, field, proposed), result[field]),
    publish: () => {
      if (plan.publish !== undefined) send(plan.publish)
    },
    keep: () => send({ action: 'keep' }),
    saveCorrections: () => {
      if (base === undefined) return
      save.mutate({
        input: { stickerId: sticker.id, baseRevisionId: base.id, edits: corrections },
        onAccepted,
      })
    },
    // Closing now would lose choices or corrections the API has not accepted.
    unsaved:
      drafts.earlier !== undefined ||
      (drafts.draft !== accepted && isEdited(baseValues, candidate, drafts.draft)),
    decide,
    save,
    sent,
    // Another tab or a newer job got there first. The refresh that followed shows what changed.
    stale: isConflict(decide.error) || isConflict(save.error),
  }
}

export type ReachState = 'loading' | 'failed' | 'none' | 'some'
export type Reach = { state: ReachState; names: string; retry: CombinedRetry | undefined }

// A failed lookup wins over members cached from before, and an incomplete one is never empty.
function reachOf(
  { known, failed }: { known: boolean; failed: CombinedRetry | undefined },
  count: number,
  names: string,
): Reach {
  let state: ReachState = 'some'
  if (count === 0) state = 'none'
  if (!known) state = 'loading'
  if (failed !== undefined) state = 'failed'
  return { state, names, retry: failed }
}

const emptyAnalysis: Revision['data'] = {
  description: '',
  text: '',
  characters: [],
  actions: [],
  emotions: [],
  intent: [],
  tags: [],
  motion: null,
}

export type AnalysisReview = ReturnType<typeof useAnalysisReview>
