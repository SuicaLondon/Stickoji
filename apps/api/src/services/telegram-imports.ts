import { inspectAsset } from '../catalog/sticker-assets.js'
import type {
  TelegramImportFailure,
  TelegramImportPreview,
  TelegramImportReceipt,
} from '../catalog/telegram-contract.js'
import {
  parseStickerSetLink,
  type StagedTelegramSticker,
  type TelegramSnapshot,
  type TelegramStickerFile,
} from '../catalog/telegram-source.js'
import { failure, success, type Result } from '../contracts/result.js'
import { TelegramApiError, type createTelegramClient } from '../platform/telegram/client.js'
import type { createImportRepository, ImportTransaction } from '../repositories/import-store.js'

type Client = Pick<ReturnType<typeof createTelegramClient>, 'getStickerSet' | 'downloadSticker'>

export type TelegramIntakeOptions = {
  client: Client
  analysisEnabled?: boolean
  previewScope?: () => string
}
export type AdminGrant = { userId: string; grantId: string }

const sampleCount = 3
const downloadConcurrency = 4

export function createTelegramImportService(
  repository: ReturnType<typeof createImportRepository>,
  { client, analysisEnabled = true }: TelegramIntakeOptions,
) {
  async function stageFiles(
    files: TelegramStickerFile[],
    samples: StagedTelegramSticker[],
    signal?: AbortSignal,
  ) {
    const previews = new Map(samples.map((file) => [file.fileId, file]))
    const staged: StagedTelegramSticker[] = []
    const pending = files.entries()
    let failed = false
    async function worker() {
      for (const [index, file] of pending) {
        if (failed || signal?.aborted) return
        const sample = previews.get(file.fileId)
        if (sample) {
          staged[index] = sample
          continue
        }
        try {
          const bytes = await client.downloadSticker(file.fileId, signal)
          staged[index] = { ...file, ...(await inspectAsset(bytes)) }
        } catch (error) {
          failed = true
          throw error
        }
      }
    }
    const results = await Promise.allSettled(Array.from({ length: downloadConcurrency }, worker))
    for (const result of results) {
      if (result.status === 'rejected') throw result.reason
    }
    signal?.throwIfAborted()
    return staged
  }

  async function preview(
    link: string,
    signal?: AbortSignal,
  ): Promise<Result<TelegramImportPreview, TelegramImportFailure>> {
    const name = parseStickerSetLink(link)
    if (!name) return failure('invalid-link')
    const shortName = name.toLowerCase()
    const existing = await repository.findTelegramSet(shortName)
    if (existing) {
      const id = await repository.saveTelegramPreview({
        shortName,
        name: existing.name,
        files: [],
        samples: [],
      })
      return success({
        id,
        name: existing.name,
        stickerCount: existing.members.length,
        samples: existing.members.slice(0, sampleCount).map(({ digest, format, moving }) => ({
          digest,
          format,
          moving,
        })),
        alreadyImported: true,
        analysisEnabled,
      })
    }

    let pack
    try {
      pack = await client.getStickerSet(name, signal)
    } catch (error) {
      if (
        error instanceof TelegramApiError &&
        (error.statusCode === 400 || error.statusCode === 404)
      ) {
        return failure('not-found')
      }
      return failure('upstream')
    }
    if (pack.sticker_type !== 'regular' || !pack.stickers.length) return failure('conflict')
    if (pack.name.toLowerCase() !== shortName || !pack.title.trim()) return failure('upstream')

    const files = pack.stickers.map(({ file_id, file_unique_id }) => ({
      fileId: file_id,
      uniqueId: file_unique_id,
    }))
    let samples
    try {
      samples = await stageFiles(files.slice(0, sampleCount), [], signal)
    } catch {
      return failure('upstream')
    }
    const set = { shortName, name: pack.title.trim(), files, samples }
    const id = await repository.saveTelegramPreview(set)
    return success({
      id,
      name: set.name,
      stickerCount: files.length,
      samples: samples.map(({ digest, format, moving }) => ({ digest, format, moving })),
      alreadyImported: false,
      analysisEnabled,
    })
  }

  async function publishPreview(
    id: string,
    signal?: AbortSignal,
    collectionId?: string,
    grant?: AdminGrant,
  ): Promise<Result<TelegramImportReceipt, TelegramImportFailure>> {
    const preview = await repository.loadTelegramPreview(id)
    if (!preview?.set) return failure('not-found')
    if (!collectionId && preview.confirmation?.setId) {
      return success({ ...preview.confirmation, setId: preview.confirmation.setId })
    }

    const set = preview.set
    const existing = await repository.findTelegramSet(set.shortName)
    let originals: StagedTelegramSticker[] = []
    if (!existing && !preview.confirmation?.setId) {
      try {
        originals = await stageFiles(set.files, set.samples, signal)
      } catch {
        return failure('upstream')
      }
    }
    if (signal?.aborted) return failure('upstream')

    return repository.transact(async (write) => {
      // Admin access can be revoked while Telegram downloads are in flight.
      if (grant && !(await write.lockAdminGrant(grant.userId, grant.grantId)))
        return failure('conflict')
      if (collectionId && !(await write.lockCollection(collectionId))) return failure('not-found')
      const saved = await write.lockTelegramPreview(id)
      if (!saved?.set) return failure('not-found')
      let result: Result<TelegramImportReceipt, TelegramImportFailure>
      if (saved.confirmation?.setId) {
        result = success(saved.confirmation)
      } else if (existing) {
        await write.saveImportReceipt(id, existing.receipt)
        result = success(existing.receipt)
      } else {
        result = await publish(write, id, set, originals)
      }
      if (result.ok) {
        if (collectionId) await write.followSet(collectionId, result.value.setId)
        await write.recordImport(result.value, collectionId)
      }
      return result
    })
  }

  async function confirm(
    id: string,
    signal?: AbortSignal,
    collectionId?: string,
    grant?: AdminGrant,
  ) {
    const result = await publishPreview(id, signal, collectionId, grant)
    if (!result.ok) await repository.recordFailure(collectionId)
    return result
  }

  async function importIntoCollection(
    setName: string,
    collectionId: string,
    signal: AbortSignal,
    grant?: AdminGrant,
  ) {
    const link = `https://t.me/addstickers/${encodeURIComponent(setName)}`
    const previewed = await preview(link, signal)
    if (!previewed.ok) {
      await repository.recordFailure(collectionId)
      return previewed
    }
    const imported = await confirm(previewed.value.id, signal, collectionId, grant)
    if (!imported.ok) return imported
    return success({ ...imported.value, name: previewed.value.name })
  }

  async function publish(
    write: ImportTransaction,
    id: string,
    set: TelegramSnapshot,
    originals: StagedTelegramSticker[],
  ) {
    const registered = await write.createTelegramSet(set)
    if (!registered) return failure('conflict')
    if ('receipt' in registered) {
      await write.saveImportReceipt(id, registered.receipt)
      return success(registered.receipt)
    }

    const { setId } = registered
    const stickerIds = new Set<string>()
    for (const original of originals.sort((a, b) => a.digest.localeCompare(b.digest))) {
      const { digest, format, moving } = original
      const stickerId = await write.upsertImportedSticker({
        digest,
        format,
        moving,
      })
      await write.saveTelegramFile(stickerId, original)
      if (stickerIds.has(stickerId)) continue
      await write.addImportedStickerToSet(setId, stickerId)
      stickerIds.add(stickerId)
    }
    const receipt = { setId, stickerIds: [...stickerIds], queued: 0 }
    await write.saveImportReceipt(id, receipt)
    return success(receipt)
  }

  return { preview, confirm, importIntoCollection }
}
