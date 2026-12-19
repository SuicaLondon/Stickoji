import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { AssetUnavailable, type AssetStorage } from '../contracts/asset-storage.js'
import { createDiskAssetStorage } from '../platform/disk-assets.js'
import { inspectMedia, maxFrames } from './media.js'

export type AnimationDecoder = (
  bytes: Buffer,
  format: 'webm' | 'png' | 'tgs',
  positions: number[],
) => Promise<Buffer[]>

const digestOf = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const inputLimit = 16 * 1024 * 1024
const positions = [0, 1 / 3, 2 / 3, 1]

function png(bytes: Buffer, page = 0) {
  return sharp(bytes, { page, limitInputPixels: inputLimit })
    .autoOrient()
    .resize(512, 512, { fit: 'inside', withoutEnlargement: true })
    .png()
    .toBuffer()
}

// Telegram imports keep the validated fingerprint, never the downloaded bytes.
export async function inspectAsset(bytes: Buffer) {
  const media = inspectMedia(bytes)
  if (!['webm', 'tgs'].includes(media.format)) await png(bytes)
  return { digest: digestOf(bytes), ...media }
}

// Interactive deployments can read and verify originals without bundling animation tools.
export function createAssets(source: string | AssetStorage, decodeAnimation?: AnimationDecoder) {
  let storage: AssetStorage
  if (typeof source === 'string') storage = createDiskAssetStorage(source)
  else storage = source

  async function read(digest: string) {
    if (!/^[a-f0-9]{64}$/.test(digest)) throw new Error('Invalid asset digest.')
    const bytes = await storage.read(digest)
    if (digestOf(bytes) !== digest) throw new AssetUnavailable('Asset digest mismatch.')
    return bytes
  }

  async function stage(bytes: Buffer) {
    const media = await inspectAsset(bytes)
    if (!storage.write) throw new Error('Asset source is read-only.')
    try {
      await storage.write(media.digest, bytes)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      await read(media.digest)
    }
    return media
  }

  async function frames(digest: string) {
    const bytes = await read(digest)
    const { format, moving } = inspectMedia(bytes)
    if (format === 'webm' || format === 'tgs' || (format === 'png' && moving)) {
      if (!decodeAnimation) throw new Error('Animation decoding is unavailable.')
      if (!moving) return decodeAnimation(bytes, format, [0])
      return decodeAnimation(bytes, format, positions)
    }
    if (!moving) return [await png(bytes)]
    const { pages = 1 } = await sharp(bytes, { limitInputPixels: inputLimit }).metadata()
    if (pages < 2 || pages > maxFrames) throw new Error('Cannot decode animation frames.')
    const result = []
    for (const pos of positions) result.push(await png(bytes, Math.round(pos * (pages - 1))))
    return result
  }

  return { stage, read, frames, decodeAnimation }
}
