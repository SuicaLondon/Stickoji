import { and, eq, inArray, sql } from 'drizzle-orm'
import type { Pool } from 'pg'
import type { Variant, VariantInput } from '../catalog/characters.js'
import { lockAdminGrant } from './admin-grant.js'
import { orm, transaction } from '../platform/db.js'
import { characterVariants as variants, stickerCharacters as links } from '../platform/schema.js'
import { recordAudit } from './audit-store.js'

type Store = ReturnType<typeof orm>

export const effectiveVariant = sql<
  string | null
>`case when ${links.manual} = 'include' then ${links.manualVariantId} else ${links.inferredVariantId} end`

export async function withVariants<T extends { id: string }>(
  store: Store,
  records: T[],
): Promise<(T & { variants?: Variant[] })[]> {
  if (!records.length) return []
  const rows = await store
    .select()
    .from(variants)
    .where(
      inArray(
        variants.characterId,
        records.map((r) => r.id),
      ),
    )
    .orderBy(variants.name)
  const grouped = new Map<string, Variant[]>()
  for (const row of rows) {
    const list = grouped.get(row.characterId) ?? []
    list.push(row)
    grouped.set(row.characterId, list)
  }
  return records.map((record) => ({ ...record, variants: grouped.get(record.id) }))
}

export function variantStore(db: Pool) {
  function saveVariant({ id, characterId, ...fields }: VariantInput) {
    return transaction(db, async (client) => {
      const tx = orm(client)
      await lockAdminGrant(tx)
      let action = 'variant.create'
      let rows
      if (id) {
        action = 'variant.update'
        rows = await tx
          .update(variants)
          .set(fields)
          .where(and(eq(variants.id, id), eq(variants.characterId, characterId)))
          .returning()
      } else {
        rows = await tx
          .insert(variants)
          .values({ characterId, ...fields })
          .returning()
      }
      const [saved] = rows
      if (!saved) return
      await recordAudit(client, {
        action,
        targetType: 'variant',
        targetId: saved.id,
        changes: { characterId, costume: saved.costume, avatarStickerId: saved.avatarStickerId },
      })
      return saved
    })
  }
  function removeVariant(id: string) {
    return transaction(db, async (client) => {
      await lockAdminGrant(orm(client))
      const [deleted] = await orm(client)
        .delete(variants)
        .where(eq(variants.id, id))
        .returning({ characterId: variants.characterId })
      if (!deleted) return false
      await recordAudit(client, {
        action: 'variant.delete',
        targetType: 'variant',
        targetId: id,
        changes: { characterId: deleted.characterId },
      })
      return true
    })
  }
  return { saveVariant, removeVariant }
}
