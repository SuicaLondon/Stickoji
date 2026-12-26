import { analysisBatchConfirm } from '../catalog/analysis-batch.js'
import type { Analysis } from '../contracts/inference.js'
import type {
  AdminAction,
  AdminGrant,
  AdminMenu,
  AnalysisAction,
  Decision,
  ReviewScope,
  Snapshot,
} from '../contracts/telegram-admin.js'
import { createAnalysisBatchRepository } from '../repositories/analysis-batch-store.js'
import type { QueuedJob } from '../repositories/job-store.js'
import { createReviewRepository } from '../repositories/review-store.js'
import { createAdminAnalysisRepository } from '../repositories/telegram-admin-analysis.js'
import { createAnalysisBatchService } from './analysis-batch.js'
import type { Deliver } from './hosted-analysis.js'
import { button, home } from './telegram-admin.js'
import { createReviewService } from './reviews.js'

export function isAnalysisAction(action: AdminAction): action is AnalysisAction {
  return ['analyze', 'confirm-analysis', 'reviews', 'review', 'decide'].includes(action.kind)
}

function back({ setId, stickerId, origin }: ReviewScope): AdminMenu['rows'] {
  const rows: AdminMenu['rows'] = []
  if (setId) rows.push([button('Back to set', origin ?? { kind: 'set', id: setId })])
  if (stickerId)
    rows.push([button('Back to sticker', origin ?? { kind: 'sticker', id: stickerId })])
  rows.push([home])
  return rows
}

function version(data: Analysis) {
  const fields = [
    ['Text', data.text],
    ['Description', data.description],
    [
      'Characters',
      data.characters
        .map((name, i) => {
          const variant = data.variantIds?.[i]
          const label = data.characterIds?.[i] ? name + ' (linked)' : name
          return variant ? label + ' · variant ' + variant.slice(0, 8) : label
        })
        .join(', '),
    ],
    ['Actions', data.actions.join(', ')],
    ['Emotions', data.emotions.join(', ')],
    ['Intent', data.intent.join(', ')],
    ['Tags', data.tags.join(', ')],
    ['Motion', data.motion],
    ...Object.entries(data.keywords ?? {}).map(([lang, words]) => [lang, words.join(', ')]),
  ]
  return fields
    .filter(([, value]) => value)
    .map(([label, value]) => label + ' · ' + value)
    .join('\n')
}

function comparisonPages(active: Analysis, proposed: Analysis) {
  const before = version(active)
  const after = version(proposed)
  const both = 'Active version\n' + before + '\n\nProposed version\n' + after
  if (both.length <= 3400) return [both]
  // Keep complete code points and room for the heading and delivery notices.
  const pages = (label: string, text: string) =>
    Array.from(text.matchAll(/[\s\S]{1,1700}/gu), ([part]) => label + '\n' + part)
  return [...pages('Active version', before), ...pages('Proposed version', after)]
}

function controls(snapshot: Snapshot, page: number, total: number) {
  const { scope, ids } = snapshot
  const rows: AdminMenu['rows'] = []
  const choice = (text: string, choice: Decision['choice'], all = false) =>
    button(text, { kind: 'decide', ...snapshot, choice, all })

  if (total > 1) {
    const next = (page + 1) % total
    rows.push([button(`Details ${next + 1}/${total}`, { kind: 'review', ...snapshot, page: next })])
  }
  rows.push([choice('Accept proposal', 'accept'), choice('Keep current', 'keep')])
  if (ids.length > 1) {
    rows.push(
      [button('Next sticker', { kind: 'review', scope, ids: [...ids.slice(1), ids[0]] })],
      [choice('Accept all remaining', 'accept', true)],
      [choice('Keep all remaining', 'keep', true)],
    )
  }
  return [...rows, ...back(scope)]
}

function confirmDecision(label: string, action: Decision): AdminMenu {
  const { ids, scope } = action
  const count = action.all ? ids.length : 1
  const accept = action.choice === 'accept'
  const verb = accept ? 'Accept' : 'Keep the current version for'
  let text = `${label}\n${verb} ${count} proposal${count === 1 ? '' : 's'}?`
  if (accept)
    text +=
      '\nThis may start paid OpenAI embedding. Current versions stay searchable until publication succeeds.'
  return {
    text,
    rows: [
      [button(accept ? 'Confirm accept' : 'Confirm keep', { ...action, confirmed: true })],
      [button('Back to review', { kind: 'review', scope, ids })],
    ],
  }
}

const deliveryIssue = 'Some jobs could not be delivered. Check the dashboard queue before retrying.'

export function createAdminAnalysis(
  db: Parameters<typeof createAdminAnalysisRepository>[0],
  options: { hosted: boolean; deliver: Deliver },
) {
  const { hosted } = options
  const repository = createAdminAnalysisRepository(db, hosted)

  async function title({ setId, stickerId }: ReviewScope) {
    if (setId)
      return Array.from((await repository.setName(setId)) ?? 'This set')
        .slice(0, 120)
        .join('')
    if (stickerId) return 'Sticker ' + stickerId.slice(0, 8)
    return 'All stickers'
  }

  function deliveryTracker() {
    // Delivery follows the transaction. Report partial outages without abandoning later jobs.
    const delivery = {
      failed: false,
      async send(job: QueuedJob) {
        try {
          await options.deliver(job)
        } catch {
          delivery.failed = true
        }
      },
    }
    return delivery
  }

  async function analyze(
    action: Extract<AnalysisAction, { kind: 'analyze' | 'confirm-analysis' }>,
    grant?: AdminGrant,
  ): Promise<AdminMenu> {
    const delivery = deliveryTracker()
    const { type, id, reanalyze, origin } = action
    // Encrypted menus may predate the restriction on collection-wide analysis.
    if (type !== 'set' && type !== 'sticker')
      return { text: 'Choose a sticker or a set to analyze.', rows: back({}) }
    const scope = type === 'set' ? { setId: id } : { stickerId: id }
    const rows = back({ ...scope, origin })
    const batch = createAnalysisBatchService(
      createAnalysisBatchRepository(db, { hosted, grant }),
      delivery.send,
    )
    if (action.kind === 'analyze') {
      const preview = await batch.preview({ type, id, reanalyze })
      const { stickerIds } = preview
      const count = stickerIds.length
      if (!count) return { text: 'No eligible stickers. Nothing was queued.', rows }
      const revisionIds = 'revisionIds' in preview ? preview.revisionIds : undefined
      const verb = reanalyze ? 'Reanalyze' : 'Analyze'
      rows.unshift([
        button(reanalyze ? 'Confirm reanalysis' : 'Confirm analysis', {
          ...action,
          kind: 'confirm-analysis',
          stickerIds,
          revisionIds,
        }),
      ])
      let text = `${await title(scope)}\n${verb} ${count} eligible sticker${count === 1 ? '' : 's'}?`
      text += '\nThis uses paid OpenAI analysis from the owner’s shared budget.'
      return {
        text: text + (reanalyze ? '\nCurrent versions stay searchable during review.' : ''),
        rows,
      }
    }
    const confirmation = analysisBatchConfirm.safeParse(action)
    if (!confirmation.success) return { text: 'Selection expired. Preview again.', rows }
    const { queued } = await batch.confirm(confirmation.data)
    if (!queued) return { text: 'Selection changed. Nothing was queued.', rows }
    const skipped = action.stickerIds.length - queued
    const status = delivery.failed ? 'Saved requests for' : 'Queued'
    let text = `${status} ${queued} sticker${queued === 1 ? '' : 's'} for analysis.`
    if (skipped) text += ` Skipped ${skipped} no longer eligible.`
    if (delivery.failed) text += '\n' + deliveryIssue
    return { text, rows }
  }

  return async function run(action: AnalysisAction, grant?: AdminGrant): Promise<AdminMenu> {
    if (action.kind === 'analyze' || action.kind === 'confirm-analysis')
      return analyze(action, grant)
    const scope =
      action.kind === 'reviews'
        ? { setId: action.setId, stickerId: action.stickerId, origin: action.origin }
        : action.scope
    const pending = await repository.pending(scope)
    const targets = new Map(pending.map((target) => [target.reviewId, target]))
    // Only a fresh list may add IDs. Keep the displayed ID first, even if it
    // was just resolved, so an individual button never applies to its successor.
    const ids = action.kind === 'reviews' ? [...targets.keys()] : action.ids
    let remaining = ids.filter((id) => targets.has(id))
    const label = await title(scope)
    function itemLabel(stickerId: string) {
      if (scope.stickerId) return label
      return label + ' · Sticker ' + stickerId.slice(0, 8)
    }
    const notices = []
    if (action.kind === 'decide') {
      const selected = (action.all ? ids : ids.slice(0, 1)).flatMap((id) => targets.get(id) ?? [])
      if (selected.length && !action.confirmed && (action.all || action.choice === 'accept')) {
        const heading = action.all ? label : itemLabel(selected[0].stickerId)
        return confirmDecision(heading, { ...action, ids: remaining })
      }
      const delivery = deliveryTracker()
      const reviews = createReviewService(
        createReviewRepository(db, { hosted, grant }),
        delivery.send,
      )
      const unresolved = new Set<string>()
      let tooLong = 0
      let saved = 0
      let queued = 0
      // Limit concurrent submissions to the runtime pool size, including deliveries.
      const concurrency = 4
      for (let start = 0; start < selected.length; start += concurrency) {
        const group = selected.slice(start, start + concurrency)
        const results = await Promise.allSettled(
          group.map((target) => reviews.submit({ ...target, action: action.choice })),
        )
        for (const [index, result] of results.entries()) {
          if (result.status === 'rejected') throw result.reason
          if (!result.value.ok) {
            if (result.value.reason !== 'conflict') unresolved.add(group[index].reviewId)
            if (result.value.reason === 'analysis-size') tooLong++
            continue
          }
          saved++
          if (result.value.value.state === 'queued') queued++
        }
      }
      if (saved)
        notices.push(action.choice === 'accept' ? `Accepted ${saved}.` : `Kept ${saved} current.`)
      if (queued) notices.push(`${queued} awaiting publication.`)
      if (delivery.failed) notices.push(deliveryIssue)
      if (tooLong)
        notices.push(
          `${tooLong} too long to publish. Shorten in the dashboard or keep the current version.`,
        )
      if (unresolved.size > tooLong) notices.push('Some proposals need edits in the dashboard.')
      const skipped = (action.all ? ids.length : 1) - saved - unresolved.size
      if (skipped) notices.push(`Skipped ${skipped} changed or unavailable.`)
      remaining = remaining.filter((id) => unresolved.has(id) || (!action.all && id !== ids[0]))
    }

    while (remaining.length) {
      const pair = await repository.comparison(remaining[0])
      if (!pair?.proposed) {
        remaining.shift()
        continue
      }
      const pages = comparisonPages(pair.active, pair.proposed)
      let page = 0
      if (action.kind === 'review' && ids[0] === remaining[0]) page = action.page ?? 0
      const item = targets.get(remaining[0])!
      const heading = `${itemLabel(item.stickerId)} · ${remaining.length} remaining`
      if (!pair.fileId) notices.push('No preview is available for this sticker.')
      return {
        text: [...notices, heading, pages[page]].join('\n'),
        rows: controls({ ids: remaining, scope }, page, pages.length),
        stickerFileId: page === 0 ? (pair.fileId ?? undefined) : undefined,
      }
    }
    return {
      text: [...notices, label + ' · No more pending reviews in this selection.'].join('\n'),
      rows: [[button('Refresh reviews', { kind: 'reviews', ...scope })], ...back(scope)],
    }
  }
}
