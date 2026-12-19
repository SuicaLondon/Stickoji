import type { createAssets } from '../catalog/assets.js'
import { inspectMedia, mimeType } from '../catalog/media.js'
import { AssetUnavailable } from '../contracts/asset-storage.js'
import { failure, success, type Result } from '../contracts/result.js'

export function createMediaService(
  assets: Pick<ReturnType<typeof createAssets>, 'read' | 'frames'>,
) {
  return {
    async original(digest: string) {
      const bytes = await assets.read(digest)
      return { bytes, contentType: mimeType(inspectMedia(bytes).format) }
    },
    async preview(digest: string): Promise<Result<Buffer, 'decode-failed'>> {
      try {
        const [png] = await assets.frames(digest)
        return success(png)
      } catch (error) {
        if (error instanceof AssetUnavailable) throw error
        if (error instanceof Error && 'code' in error && error.code === 'ENOENT') throw error
        return failure('decode-failed')
      }
    },
  }
}
