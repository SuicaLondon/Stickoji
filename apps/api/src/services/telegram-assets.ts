import { AssetUnavailable, type AssetStorage } from '../contracts/asset-storage.js'
import type { createTelegramClient } from '../platform/telegram/client.js'
import type { createFileLookup } from '../repositories/media-store.js'

export function createTelegramAssetStorage(
  findFileId: ReturnType<typeof createFileLookup>,
  client: Pick<ReturnType<typeof createTelegramClient>, 'downloadSticker'>,
  legacy: Pick<AssetStorage, 'read'>,
): AssetStorage {
  const pending = new Map<string, Promise<Buffer>>()

  async function download(digest: string) {
    const fileId = await findFileId(digest)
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
      const active = pending.get(digest)
      if (active) return active
      const request = download(digest).finally(() => pending.delete(digest))
      pending.set(digest, request)
      return request
    },
  }
}
