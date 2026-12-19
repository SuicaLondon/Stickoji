import { setTimeout as wait } from 'node:timers/promises'
import { AssetUnavailable, type AssetStorage } from '../contracts/asset-storage.js'
import { TelegramApiError, type createTelegramClient } from '../platform/telegram/client.js'
import type { createFileLookup } from '../repositories/media-store.js'

type Downloader = Pick<ReturnType<typeof createTelegramClient>, 'downloadSticker'>

// Retry only the read, before the worker can dispatch a paid request.
export function analysisDownloads(client: Downloader): Downloader {
  return {
    async downloadSticker(fileId, signal) {
      try {
        return await client.downloadSticker(fileId, signal)
      } catch (error) {
        if (!(error instanceof TelegramApiError) || signal?.aborted) throw error
        const { statusCode, retryAfterSeconds } = error
        const temporary =
          statusCode === undefined || statusCode === 408 || statusCode === 429 || statusCode >= 500
        const seconds = retryAfterSeconds ?? 1
        if (!temporary || seconds > 2) throw error
        await wait(seconds * 1000, undefined, { signal })
        return client.downloadSticker(fileId, signal)
      }
    },
  }
}

export function createTelegramAssetStorage(
  findFileId: ReturnType<typeof createFileLookup>,
  client: Downloader,
  legacy: Pick<AssetStorage, 'read'>,
  previewScope?: () => string,
): AssetStorage {
  const pending = new Map<string, Promise<Buffer>>()

  async function download(digest: string, scope?: string) {
    const fileId = await findFileId(digest, scope)
    if (fileId === null) return legacy.read(digest)
    if (!fileId) {
      throw Object.assign(new Error('Sticker not found.'), { code: 'ENOENT' })
    }
    try {
      return await client.downloadSticker(fileId)
    } catch {
      throw new AssetUnavailable('Telegram download failed.')
    }
  }

  return {
    read(digest) {
      // Share concurrent reads only. Release the bytes on either success or failure.
      const scope = previewScope?.()
      const key = `${scope ?? ''}:${digest}`
      const active = pending.get(key)
      if (active) return active
      const request = download(digest, scope).finally(() => pending.delete(key))
      pending.set(key, request)
      return request
    },
  }
}
