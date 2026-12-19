import { and, eq, inArray, isNull, isNotNull, or, sql } from 'drizzle-orm'
import type { Pool, PoolClient } from 'pg'
import type { Assignment, ProfileInput, DraftRequest } from '../catalog/characters.js'
import { recordAudit } from './audit-store.js'
import { effectiveVariant, variantStore, withVariants } from './variant-store.js'
import { lockAdminGrant } from './admin-grant.js'
import { orm, transaction } from '../platform/db.js'
import {
  characters,
  characterVariants,
  characterReferences as refs,
  collectionCharacters as groups,
  stickerCharacters as links,
  characterReviews,
  revisions,
  stickers,
  collections,
} from '../platform/schema.js'

export const linked = or(
  eq(links.manual, 'include'),
  and(isNull(links.manual), eq(links.inferred, true)),
)

async function profiles(store: ReturnType<typeof orm>, id?: string) {
  let profileFilter, referenceFilter, collectionFilter
  if (id) {
    profileFilter = eq(characters.id, id)
    referenceFilter = eq(refs.characterId, id)
    collectionFilter = eq(groups.characterId, id)
  }
  const rows = await store.select().from(characters).where(profileFilter).orderBy(characters.name)
  const records = new Map(
    rows.map((row) => [
      row.id,
      { ...row, referenceStickerIds: [] as string[], collectionIds: [] as string[] },
    ]),
  )
  const references = await store.select().from(refs).where(referenceFilter).orderBy(refs.stickerId)
  for (const item of references)
    records.get(item.characterId)?.referenceStickerIds.push(item.stickerId)
  const memberships = await store
    .select()
    .from(groups)
    .where(collectionFilter)
    .orderBy(groups.collectionId)
  for (const item of memberships)
    records.get(item.characterId)?.collectionIds.push(item.collectionId)
  return withVariants(store, [...records.values()])
}

async function save(db: Pool, input: ProfileInput) {
  return transaction(db, async (client) => {
    const store = orm(client)
    await lockAdminGrant(store)
    const { referenceStickerIds, collectionIds, ...fields } = input
    let characterId: string
    let action = 'character.create'
    if ('id' in fields) {
      action = 'character.update'
      const { id, ...patch } = fields
      const [row] = await store
        .select({ id: characters.id })
        .from(characters)
        .where(eq(characters.id, id))
        .for('update')
      if (!row) return
      characterId = id
      if (Object.keys(patch).length)
        await store.update(characters).set(patch).where(eq(characters.id, id))
    } else {
      const [row] = await store.insert(characters).values(fields).returning({ id: characters.id })
      characterId = row.id
    }
    if (referenceStickerIds) {
      await store.delete(refs).where(eq(refs.characterId, characterId))
      if (referenceStickerIds.length)
        await store
          .insert(refs)
          .values(referenceStickerIds.map((stickerId) => ({ characterId, stickerId })))
    }
    if (collectionIds) {
      await store.delete(groups).where(eq(groups.characterId, characterId))
      if (collectionIds.length)
        await store
          .insert(groups)
          .values(collectionIds.map((collectionId) => ({ characterId, collectionId })))
    }
    await recordAudit(client, {
      action,
      targetType: 'character',
      targetId: characterId,
      changes: {
        fields: Object.keys(input).filter((key) => key !== 'id'),
        ...(collectionIds && { collectionIds }),
        ...(referenceStickerIds && { referenceStickerIds }),
        ...(fields.avatarStickerId !== undefined && { avatarStickerId: fields.avatarStickerId }),
      },
    })
    return (await profiles(store, characterId))[0]
  })
}

// Refresh model evidence inside the revision transaction. Manual decisions survive either outcome.
export async function publishCharacters(
  client: PoolClient,
  stickerId: string,
  matches: (string | null)[],
  variantIds: (string | null)[] = [],
) {
  const ids = matches.filter((id) => id !== null)
  const store = orm(client)
  await store.delete(links).where(and(eq(links.stickerId, stickerId), isNull(links.manual)))
  await store
    .update(links)
    .set({ inferred: false, inferredVariantId: null })
    .where(eq(links.stickerId, stickerId))
  if (!ids.length) return
  const existing = await store
    .select({ id: characters.id })
    .from(characters)
    .where(inArray(characters.id, ids))
    .for('key share')
  const requested = variantIds.filter((id) => id !== null)
  const valid = new Map<string, string>()
  if (requested.length) {
    const variants = await store
      .select({ id: characterVariants.id, characterId: characterVariants.characterId })
      .from(characterVariants)
      .where(inArray(characterVariants.id, requested))
      .for('key share')
    for (const v of variants) {
      if (matches.some((id, i) => id === v.characterId && variantIds[i] === v.id))
        valid.set(v.characterId, v.id)
    }
  }
  if (existing.length)
    await store
      .insert(links)
      .values(
        existing.map(({ id }) => ({
          characterId: id,
          stickerId,
          inferred: true,
          inferredVariantId: valid.get(id) ?? null,
        })),
      )
      .onConflictDoUpdate({
        target: [links.stickerId, links.characterId],
        set: { inferred: true, inferredVariantId: sql`excluded.inferred_variant_id` },
      })
}

export function createCharacterRepository(db: Pool) {
  const store = orm(db)
  function assign({ characterId, stickerIds, mode, variantId }: Assignment) {
    return transaction(db, async (client) => {
      const tx = orm(client)
      await lockAdminGrant(tx)
      let restored: Set<string> | undefined
      if (mode === 'inherit') {
        const rows = await tx
          .update(links)
          .set({ manual: null, manualVariantId: null })
          .where(
            and(
              eq(links.characterId, characterId),
              inArray(links.stickerId, stickerIds),
              isNotNull(links.manual),
            ),
          )
          .returning({ id: links.stickerId })
        restored = new Set(rows.map((row) => row.id))
      } else {
        const patch = { manual: mode, manualVariantId: variantId ?? null }
        await tx
          .insert(links)
          .values(stickerIds.map((stickerId) => ({ stickerId, characterId, ...patch })))
          .onConflictDoUpdate({ target: [links.stickerId, links.characterId], set: patch })
      }
      await recordAudit(
        client,
        ...stickerIds.map((targetId) => ({
          action: 'character.assign',
          targetType: 'sticker',
          targetId,
          changes: { characterId, mode, variantId: variantId ?? null },
          ...(restored && !restored.has(targetId) && { outcome: 'skipped' as const }),
        })),
      )
    })
  }
  function collection(characterId: string, collectionId: string, add: boolean) {
    return transaction(db, async (client) => {
      const tx = orm(client)
      await lockAdminGrant(tx)
      let result
      if (add)
        result = await tx.insert(groups).values({ characterId, collectionId }).onConflictDoNothing()
      else
        result = await tx
          .delete(groups)
          .where(and(eq(groups.characterId, characterId), eq(groups.collectionId, collectionId)))
      await recordAudit(client, {
        action: 'character.collection',
        targetType: 'character',
        targetId: characterId,
        changes: { collectionId, linked: add },
        ...(!result.rowCount && { outcome: 'skipped' }),
      })
    })
  }
  async function unreviewed() {
    const rows = await store
      .select({
        stickerId: stickers.id,
        revisionId: revisions.id,
        names: sql<string[]>`${revisions.data}->'characters'`,
        matches: sql<(string | null)[]>`${revisions.data}->'characterIds'`,
      })
      .from(stickers)
      .innerJoin(revisions, eq(stickers.active_revision, revisions.id))
      .leftJoin(characterReviews, eq(characterReviews.revisionId, revisions.id))
      .where(
        and(
          isNull(characterReviews.revisionId),
          sql`${revisions.data}->'characterIds' @> '[null]'::jsonb`,
        ),
      )
      .orderBy(stickers.id)
    return rows.flatMap(({ names, matches, ...row }) => {
      const subjects = names.filter((_, i) => matches[i] === null)
      if (!subjects.length) return []
      return [{ ...row, subjects }]
    })
  }
  function review(stickerId: string, revisionId: string) {
    return transaction(db, async (client) => {
      const tx = orm(client)
      await lockAdminGrant(tx)
      const [row] = await tx
        .select({ id: stickers.id })
        .from(stickers)
        .where(and(eq(stickers.id, stickerId), eq(stickers.active_revision, revisionId)))
        .for('share')
      if (!row) return false
      const result = await tx.insert(characterReviews).values({ revisionId }).onConflictDoNothing()
      await recordAudit(client, {
        action: 'character.review',
        targetType: 'sticker',
        targetId: stickerId,
        changes: { revisionId },
        ...(!result.rowCount && { outcome: 'skipped' }),
      })
      return true
    })
  }
  async function draftNotes({ collectionIds = [] }: DraftRequest) {
    const notes = await store
      .select({ name: collections.name, context: collections.context })
      .from(collections)
      .where(inArray(collections.id, collectionIds))
    if (notes.length !== collectionIds.length) return
    return notes
  }
  function remove(id: string) {
    return transaction(db, async (client) => {
      await lockAdminGrant(orm(client))
      const result = await orm(client).delete(characters).where(eq(characters.id, id))
      if (!result.rowCount) return false
      await recordAudit(client, {
        action: 'character.delete',
        targetType: 'character',
        targetId: id,
      })
      return true
    })
  }
  return {
    ...variantStore(db),
    list: () => profiles(store),
    save: (input: ProfileInput) => save(db, input),
    remove,
    assign,
    collection,
    review,
    unreviewed,
    draftNotes,
    bindings: async () => {
      const rows = await store
        .select({
          stickerId: links.stickerId,
          characterId: links.characterId,
          inferred: links.inferred,
          variantId: effectiveVariant,
          manual: links.manual,
          linked: sql<boolean>`coalesce(${linked},false)`,
        })
        .from(links)
        .where(or(eq(links.inferred, true), isNotNull(links.manual)))
        .orderBy(links.stickerId, links.characterId)
      return rows.map(({ variantId, ...link }) => ({ ...link, variantId: variantId ?? undefined }))
    },
  }
}
