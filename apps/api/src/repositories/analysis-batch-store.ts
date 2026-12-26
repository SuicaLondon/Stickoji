import { randomUUID } from 'node:crypto'
import { and, eq, inArray, isNotNull, isNull, ne, notExists } from 'drizzle-orm'
import type { Pool } from 'pg'
import type { AdminGrant } from '../contracts/telegram-admin.js'
import { lockAdminGrant } from './admin-grant.js'
import {
  validHostedSelection,
  type AnalysisConfirmation,
  type AnalysisScope,
} from '../catalog/analysis-batch.js'
import { orm, transaction } from '../platform/db.js'
import { jobs, setStickers, stickers } from '../platform/schema.js'
import { recordAudit } from './audit-store.js'
import { eligibleStickers } from './scope-store.js'
import { hostedSticker, type QueuedJob } from './job-store.js'

function candidates(
  store: ReturnType<typeof orm>,
  scope: AnalysisScope,
  hosted: boolean,
  approvedIds?: string[],
) {
  let target
  if (scope.type === 'collection')
    target = inArray(stickers.id, eligibleStickers(store, [scope.id]))
  if (scope.type === 'sticker') target = eq(stickers.id, scope.id)
  if (scope.type === 'set') {
    const members = store
      .select({ id: setStickers.sticker_id })
      .from(setStickers)
      .where(eq(setStickers.set_id, scope.id))
    target = inArray(stickers.id, members)
  }
  let revision = isNull(stickers.active_revision)
  if (scope.reanalyze) revision = isNotNull(stickers.active_revision)
  const openJob = store
    .select({ id: jobs.id })
    .from(jobs)
    .where(and(eq(jobs.sticker_id, stickers.id), ne(jobs.state, 'completed')))
  return store
    .select({ id: stickers.id, revisionId: stickers.active_revision })
    .from(stickers)
    .where(
      and(
        target,
        revision,
        notExists(openJob),
        approvedIds && inArray(stickers.id, approvedIds),
        hosted ? hostedSticker(store) : undefined,
      ),
    )
    .orderBy(stickers.id)
}

export function createAnalysisBatchRepository(
  db: Pool,
  { hosted = false, grant }: { hosted?: boolean; grant?: AdminGrant } = {},
) {
  return {
    async preview(scope: AnalysisScope) {
      return candidates(orm(db), scope, hosted)
    },
    async confirm(scope: AnalysisConfirmation) {
      const { stickerIds, revisionIds } = scope
      if (!stickerIds.length) return []
      if (hosted && !validHostedSelection(scope)) return []
      return transaction(db, async (client) => {
        const store = orm(client)
        await lockAdminGrant(store, grant)
        const rows = await candidates(store, scope, hosted, stickerIds).for('update', {
          of: stickers,
        })
        // A replay must not replace a revision published since the preview.
        const eligible = rows.filter(
          ({ id, revisionId }) => !scope.reanalyze || revisionIds?.[id] === revisionId,
        )
        let queued: (QueuedJob & { stickerId: string })[] = []
        if (eligible.length) {
          queued = await store
            .insert(jobs)
            .values(eligible.map(({ id }) => ({ sticker_id: id, hosted })))
            .onConflictDoNothing()
            .returning({ id: jobs.id, sync_xid: jobs.sync_xid, stickerId: jobs.sticker_id })
        }

        const batchId = randomUUID()
        const jobIds = new Map(queued.map((row) => [row.stickerId, row.id]))
        const selected = new Map<string, string | null>()
        for (const id of stickerIds) {
          let baseRevisionId = null
          if (scope.reanalyze) baseRevisionId = revisionIds?.[id] ?? null
          selected.set(id.toLowerCase(), baseRevisionId)
        }
        const events = Array.from(selected, ([id, baseRevisionId]) => {
          const jobId = jobIds.get(id) ?? null
          return {
            action: 'analysis.request',
            targetType: 'sticker',
            targetId: id,
            ...(!jobId && { outcome: 'skipped' as const }),
            changes: {
              batchId,
              scopeType: scope.type,
              scopeId: scope.id,
              jobId,
              reanalyze: scope.reanalyze ?? false,
              baseRevisionId,
            },
          }
        })
        await recordAudit(client, ...events)
        return queued
      })
    },
  }
}
