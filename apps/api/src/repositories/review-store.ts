import { and, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm'
import type { Pool } from 'pg'
import type { AdminGrant } from '../contracts/telegram-admin.js'
import { lockAdminGrant } from './admin-grant.js'
import type { Analysis } from '../contracts/inference.js'
import type { ManualReview, ReviewDecision } from '../catalog/analysis-review.js'
import { orm, transaction } from '../platform/db.js'
import {
  characterReviews,
  characters,
  characterVariants,
  jobs,
  revisions,
  stickers,
} from '../platform/schema.js'
import { recordAudit } from './audit-store.js'
import { deliveryFields, hostedSticker } from './job-store.js'

type Target = Pick<ManualReview, 'stickerId' | 'baseRevisionId'>

export function createReviewRepository(
  db: Pool,
  { hosted = false, grant }: { hosted?: boolean; grant?: AdminGrant } = {},
) {
  const store = orm(db)
  function list(id: string) {
    return store
      .select({
        stickerId: jobs.sticker_id,
        reviewId: jobs.id,
        baseRevisionId: jobs.base_revision,
        createdAt: jobs.created_at,
        model: jobs.model,
        promptVersion: jobs.prompt_version,
        candidate: jobs.proposal,
        decision: jobs.decision,
        resultRevisionId: jobs.result_revision,
      })
      .from(jobs)
      .where(and(eq(jobs.sticker_id, id), isNotNull(jobs.proposal)))
      .orderBy(desc(jobs.created_at), desc(jobs.id))
  }

  async function active({ stickerId, baseRevisionId }: Target) {
    const [row] = await store
      .select({ data: revisions.data, moving: stickers.moving })
      .from(stickers)
      .innerJoin(revisions, eq(stickers.active_revision, revisions.id))
      .where(and(eq(stickers.id, stickerId), eq(revisions.id, baseRevisionId)))
    return row
  }

  function pending({ reviewId, stickerId, baseRevisionId }: ReviewDecision) {
    return and(
      eq(jobs.id, reviewId),
      eq(jobs.sticker_id, stickerId),
      eq(jobs.base_revision, baseRevisionId),
      eq(jobs.state, 'review'),
    )
  }

  async function candidate(input: ReviewDecision) {
    const [row] = await store.select({ data: jobs.proposal }).from(jobs).where(pending(input))
    return row?.data
  }

  async function validCharacters(entries: NonNullable<ManualReview['edits']['characters']>) {
    const ids = new Set(entries.map((c) => c.characterId).filter((id) => id !== null))
    if (!ids.size) return true
    const found = await store
      .select({ id: characters.id, name: characters.name })
      .from(characters)
      .where(inArray(characters.id, [...ids]))
    const names = new Map(found.map((c) => [c.id, c.name]))
    if (entries.some((c) => c.characterId && names.get(c.characterId) !== c.name)) return false
    const variants = entries.map((c) => c.variantId).filter((id) => id !== null)
    if (!variants.length) return true
    const owners = await store
      .select({ id: characterVariants.id, owner: characterVariants.characterId })
      .from(characterVariants)
      .where(inArray(characterVariants.id, variants))
    return entries.every(
      (c) => !c.variantId || owners.some((v) => v.id === c.variantId && v.owner === c.characterId),
    )
  }

  async function publishKeywords(tx: typeof store, input: ReviewDecision, data: Analysis) {
    const [source] = await tx
      .select({
        model: jobs.model,
        promptVersion: jobs.prompt_version,
        embedding: revisions.embedding,
        embeddingModel: revisions.embedding_model,
        reviewed: characterReviews.revisionId,
      })
      .from(jobs)
      .innerJoin(revisions, eq(jobs.base_revision, revisions.id))
      .leftJoin(characterReviews, eq(characterReviews.revisionId, revisions.id))
      .where(pending(input))
      .for('update', { of: jobs })
    if (!source?.model || !source.promptVersion) return null
    const [published] = await tx
      .insert(revisions)
      .values({
        model: source.model,
        prompt_version: source.promptVersion,
        embedding: source.embedding,
        embedding_model: source.embeddingModel,
        sticker_id: input.stickerId,
        data,
      })
      .returning({ id: revisions.id })
    if (source.reviewed) await tx.insert(characterReviews).values({ revisionId: published.id })
    await tx
      .update(stickers)
      .set({ active_revision: published.id })
      .where(eq(stickers.id, input.stickerId))
    return published.id
  }

  // Both snapshots are immutable. Recheck the active pointer under lock before any write.
  function save(
    input: ManualReview | ReviewDecision,
    data: Analysis | null,
    reuseEmbedding = false,
  ) {
    return transaction(db, async (client) => {
      const tx = orm(client)
      await lockAdminGrant(tx, grant)
      const [current] = await tx
        .select({ id: stickers.id })
        .from(stickers)
        .where(
          and(
            eq(stickers.id, input.stickerId),
            eq(stickers.active_revision, input.baseRevisionId),
            hosted ? hostedSticker(tx) : undefined,
          ),
        )
        .for('update')
      if (!current) return null
      if (!('action' in input)) {
        const [job] = await tx
          .insert(jobs)
          .values({
            sticker_id: input.stickerId,
            hosted,
            stage: 'embedding',
            state: 'review',
            base_revision: input.baseRevisionId,
            proposal: data,
            model: 'manual',
            prompt_version: 'manual',
          })
          .onConflictDoNothing()
          .returning(deliveryFields)
        if (!job) return null
        await recordAudit(client, {
          action: 'review.edit',
          targetType: 'sticker',
          targetId: input.stickerId,
          changes: {
            reviewId: job.id,
            baseRevisionId: input.baseRevisionId,
            editedFields: Object.keys(input.edits),
          },
        })
        return job
      }
      let resultRevision: string | undefined
      if (input.action === 'keep') resultRevision = input.baseRevisionId
      if (reuseEmbedding && data) {
        const revision = await publishKeywords(tx, input, data)
        if (!revision) return null
        resultRevision = revision
      }
      const [job] = await tx
        .update(jobs)
        .set({
          decision: input.action,
          hosted,
          state: 'queued',
          draft: data,
          available_at: sql`now()`,
          ...(resultRevision && {
            state: 'completed' as const,
            draft: null,
            result_revision: resultRevision,
          }),
        })
        .where(pending(input))
        .returning(deliveryFields)
      if (!job) return null
      await recordAudit(client, {
        action: `review.${input.action}`,
        targetType: 'sticker',
        targetId: input.stickerId,
        changes: {
          reviewId: job.id,
          baseRevisionId: input.baseRevisionId,
          resultRevisionId: resultRevision ?? null,
          state: job.state,
          ...(input.action === 'merge' && {
            fromCandidate: input.fromCandidate,
            editedFields: Object.keys(input.edits ?? {}),
          }),
        },
      })
      return job
    })
  }

  return { list, active, candidate, validCharacters, save }
}
export type ReviewRepository = ReturnType<typeof createReviewRepository>
