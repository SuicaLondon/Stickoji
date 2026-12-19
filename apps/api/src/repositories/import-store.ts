import { and, eq, gt, isNotNull, isNull, lte, sql } from 'drizzle-orm'
import type { Pool, PoolClient } from 'pg'
import { orm, transaction } from '../platform/db.js'
import { recordAudit } from './audit-store.js'
import {
  administrators,
  collections,
  collectionSets,
  previews,
  setStickers,
  stickers,
  stickerSets,
  telegramStickerFiles,
} from '../platform/schema.js'
import { maxCatalogNameLength } from '../catalog/names.js'
import type { TelegramImportReceipt } from '../catalog/telegram-contract.js'
import type { TelegramSnapshot, TelegramStickerFile } from '../catalog/telegram-source.js'

async function findTelegramSet(store: ReturnType<typeof orm>, shortName: string) {
  const [set] = await store
    .select({ setId: stickerSets.id, name: stickerSets.name })
    .from(stickerSets)
    .where(eq(stickerSets.telegram_short_name, shortName))
  if (!set) return null
  const members = await store
    .select({
      id: stickers.id,
      digest: stickers.digest,
      format: stickers.format,
      moving: stickers.moving,
    })
    .from(setStickers)
    .innerJoin(stickers, eq(stickers.id, setStickers.sticker_id))
    .where(eq(setStickers.set_id, set.setId))
    .orderBy(setStickers.sticker_id)
  return {
    name: set.name,
    members,
    receipt: { setId: set.setId, stickerIds: members.map(({ id }) => id), queued: 0 },
  }
}

const scopeField = sql<string>`${previews.telegram_set}->>'previewScope'`
const cutoff = sql`now() - interval '30 minutes'`

// Bot and local imports have no hosted scope. Signed-in owners can only read
// the samples and confirm the snapshot from their own recent preview.
export function visibleTelegramPreview(scope?: string) {
  if (!scope) return isNull(scopeField)
  return and(eq(scopeField, scope), gt(previews.created_at, cutoff))
}

function telegramPreview(store: ReturnType<typeof orm>, id: string, scope?: string) {
  return store
    .select({ set: previews.telegram_set, confirmation: previews.confirmation })
    .from(previews)
    .where(
      and(eq(previews.id, id), isNotNull(previews.telegram_set), visibleTelegramPreview(scope)),
    )
}

function importTransaction(client: PoolClient, scope?: string) {
  const store = orm(client)

  async function upsertImportedSticker(
    sticker: Pick<typeof stickers.$inferInsert, 'digest' | 'format' | 'moving'>,
  ) {
    const [saved] = await store
      .insert(stickers)
      .values(sticker)
      .onConflictDoUpdate({ target: stickers.digest, set: { digest: sticker.digest } })
      .returning({ id: stickers.id })
    return saved.id
  }

  async function addImportedStickerToSet(setId: string, stickerId: string) {
    await store.insert(setStickers).values({ set_id: setId, sticker_id: stickerId })
  }

  async function saveImportReceipt(id: string, confirmation: TelegramImportReceipt) {
    await store.update(previews).set({ confirmation }).where(eq(previews.id, id))
  }

  async function createTelegramSet({ shortName, name }: TelegramSnapshot) {
    function nameWithSuffix(suffix = '') {
      const title = name
        .slice(0, maxCatalogNameLength - suffix.length)
        .replace(/[\uD800-\uDBFF]$/, '')
        .trimEnd()
      return title + suffix
    }

    async function insert(displayName: string) {
      const [set] = await store
        .insert(stickerSets)
        .values({
          name: displayName,
          telegram_short_name: shortName,
        })
        .onConflictDoNothing()
        .returning({ setId: stickerSets.id })
      return set
    }

    const existing = await findTelegramSet(store, shortName)
    if (existing) return { receipt: existing.receipt }
    const created = await insert(nameWithSuffix())
    if (created) return created
    const alternative = await insert(nameWithSuffix(` (${shortName})`))
    if (alternative) return alternative
    const concurrent = await findTelegramSet(store, shortName)
    if (concurrent) return { receipt: concurrent.receipt }
    return null
  }

  async function saveTelegramFile(stickerId: string, file: TelegramStickerFile) {
    await store
      .insert(telegramStickerFiles)
      .values({ file_unique_id: file.uniqueId, file_id: file.fileId, sticker_id: stickerId })
      .onConflictDoUpdate({
        target: telegramStickerFiles.file_unique_id,
        set: { file_id: file.fileId, sticker_id: stickerId },
      })
  }

  return {
    upsertImportedSticker,
    addImportedStickerToSet,
    saveImportReceipt,
    createTelegramSet,
    saveTelegramFile,
    async recordImport(receipt: TelegramImportReceipt, collectionId?: string) {
      await recordAudit(client, {
        action: 'set.import',
        targetType: 'set',
        targetId: receipt.setId,
        changes: { collectionId: collectionId ?? null, stickerCount: receipt.stickerIds.length },
      })
    },
    async lockAdminGrant(userId: string, grantId: string) {
      const [grant] = await store
        .select({ id: administrators.grant_id })
        .from(administrators)
        .where(
          and(
            eq(administrators.telegram_user_id, BigInt(userId)),
            eq(administrators.grant_id, grantId),
          ),
        )
        .for('share')
      return grant
    },
    async lockTelegramPreview(id: string) {
      const [preview] = await telegramPreview(store, id, scope).for('update')
      return preview
    },
    async lockCollection(id: string) {
      const [collection] = await store
        .select({ id: collections.id })
        .from(collections)
        .where(eq(collections.id, id))
        .for('key share')
      return collection
    },
    async followSet(collectionId: string, setId: string) {
      await store
        .insert(collectionSets)
        .values({ collection_id: collectionId, set_id: setId })
        .onConflictDoNothing()
    },
  }
}

export type ImportTransaction = ReturnType<typeof importTransaction>

export function listImportCollections(db: Pool) {
  return orm(db)
    .select({ id: collections.id, name: collections.name })
    .from(collections)
    .orderBy(collections.name)
}

export function createImportRepository(db: Pool, previewScope?: () => string) {
  const store = orm(db)

  function transact<T>(run: (write: ImportTransaction) => Promise<T>) {
    return transaction(db, (client) => run(importTransaction(client, previewScope?.())))
  }

  return {
    transact,
    recordFailure: (collectionId?: string) =>
      recordAudit(db, {
        action: 'set.import',
        targetType: 'set',
        targetId: null,
        outcome: 'failed',
        changes: { collectionId: collectionId ?? null },
      }),
    findTelegramSet: (shortName: string) => findTelegramSet(store, shortName),
    async loadTelegramPreview(id: string) {
      const [preview] = await telegramPreview(store, id, previewScope?.())
      return preview
    },
    async saveTelegramPreview(set: TelegramSnapshot) {
      const scope = previewScope?.()
      if (scope) {
        // Reclaim expired hosted snapshots on demand without an idle polling job.
        await store
          .delete(previews)
          .where(and(isNotNull(scopeField), lte(previews.created_at, cutoff)))
        set = { ...set, previewScope: scope }
      }
      const [preview] = await store
        .insert(previews)
        .values({ items: [], telegram_set: set })
        .returning({ id: previews.id })
      return preview.id
    },
  }
}
