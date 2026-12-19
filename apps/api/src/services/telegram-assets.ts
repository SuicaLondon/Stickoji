import { AssetUnavailable, type AssetStorage } from '../contracts/asset-storage.js'
import type { createTelegramClient } from '../platform/telegram/client.js'
import type { createFileLookup } from '../repositories/media-store.js'

export function createTelegramAssetStorage(
  findFileId: ReturnType<typeof createFileLookup>,
  client: Pick<ReturnType<typeof createTelegramClient>, 'downloadSticker'>,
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
