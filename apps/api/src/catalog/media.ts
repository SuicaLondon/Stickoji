import { gunzipSync } from 'node:zlib'

export const maxFrames = 180

function invalid(format: string): never {
  throw new Error(`Invalid or truncated ${format} sticker. Export the original file again.`)
}

function animatedPng(bytes: Buffer) {
  if (bytes.toString('latin1', 12, 16) !== 'IHDR' || bytes.readUInt32BE(8) !== 13) {
    invalid('PNG')
  }
  let moving = false
  let image = false
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const size = bytes.readUInt32BE(offset)
    const type = bytes.toString('latin1', offset + 4, offset + 8)
    if (offset + size + 12 > bytes.length) invalid('PNG')
    if (type === 'acTL' && size === 8) moving = bytes.readUInt32BE(offset + 8) > 1
    if (type === 'IDAT' && size > 0) image = true
    if (type === 'IEND' && image) return moving
    offset += size + 12
  }
  return invalid('PNG')
}

function animatedGif(bytes: Buffer) {
  // Skip color tables and length-prefixed data blocks. Compressed pixels can contain 0x2c.
  const paletteSize = (flags: number) => {
    if (!(flags & 0x80)) return 0
    return 3 << ((flags & 7) + 1)
  }
  let offset = 13 + paletteSize(bytes.readUInt8(10))
  let count = 0
  while (offset < bytes.length) {
    const block = bytes.readUInt8(offset++)
    if (block === 0x3b && count > 0) return count > 1
    if (block === 0x2c && offset + 10 <= bytes.length) {
      offset += 10 + paletteSize(bytes.readUInt8(offset + 8))
      count++
    } else if (block === 0x21) {
      offset++
    } else {
      invalid('GIF')
    }
    while (offset < bytes.length) {
      const size = bytes.readUInt8(offset++)
      if (!size) break
      offset += size
    }
  }
  return invalid('GIF')
}

function inspectTgs(bytes: Buffer) {
  let data
  try {
    data = JSON.parse(gunzipSync(bytes, { maxOutputLength: 4 * 1024 * 1024 }).toString())
  } catch {
    throw new Error('Expected a gzip-compressed TGS animation with at most 4 MiB of JSON.')
  }
  if (
    !Array.isArray(data?.layers) ||
    // TGS is self-contained. Lottie can preload URLs even when playback is paused.
    (data.assets != null &&
      (!Array.isArray(data.assets) ||
        data.assets.some(
          (asset: unknown) =>
            !asset || typeof asset !== 'object' || 'p' in asset || 'u' in asset || 't' in asset,
        ))) ||
    data.segments != null ||
    data.fonts != null ||
    ![data.fr, data.ip, data.op, data.w, data.h].every(Number.isFinite) ||
    data.fr <= 0 ||
    data.w <= 0 ||
    data.h <= 0 ||
    data.op <= data.ip
  ) {
    invalid('TGS')
  }
  return { format: 'tgs', moving: data.op - data.ip > 1 }
}

export function inspectMedia(bytes: Buffer): { format: string; moving: boolean } {
  if (bytes.length > 10 * 1024 * 1024) throw new Error('Sticker exceeds the 10 MiB size limit.')
  if (bytes.length < 12) invalid('media')
  const header = bytes.toString('latin1', 0, 12)
  if (header.startsWith('\x89PNG\r\n\x1a\n')) {
    return { format: 'png', moving: animatedPng(bytes) }
  }
  if (header.startsWith('\xff\xd8\xff')) {
    const scan = bytes.indexOf('\xff\xda', 2, 'latin1')
    if (scan < 0 || bytes.lastIndexOf('\xff\xd9', bytes.length, 'latin1') <= scan + 4) {
      invalid('JPEG')
    }
    return { format: 'jpeg', moving: false }
  }
  if (header.startsWith('GIF87a') || header.startsWith('GIF89a')) {
    return { format: 'gif', moving: animatedGif(bytes) }
  }
  if (header.startsWith('RIFF') && header.endsWith('WEBP')) {
    const chunk = bytes.toString('latin1', 12, 16)
    if (
      bytes.length < 25 ||
      bytes.readUInt32LE(4) + 8 !== bytes.length ||
      !['VP8 ', 'VP8L', 'VP8X'].includes(chunk) ||
      bytes.readUInt32LE(16) + 20 > bytes.length
    ) {
      invalid('WebP')
    }
    return { format: 'webp', moving: chunk === 'VP8X' && !!(bytes.readUInt8(20) & 2) }
  }
  if (header.startsWith('\x1a\x45\xdf\xa3')) {
    const header = bytes.subarray(0, 4096)
    if (
      !header.includes('\x42\x82\x84webm', 0, 'latin1') ||
      !header.includes('\x18\x53\x80\x67', 0, 'latin1') ||
      !bytes.includes('\x1f\x43\xb6\x75', 0, 'latin1')
    )
      invalid('WebM')
    return { format: 'webm', moving: true }
  }
  if (header.startsWith('\x1f\x8b')) return inspectTgs(bytes)
  throw new Error('Unsupported sticker. Choose a PNG, JPEG, WebP, GIF, WebM or TGS file.')
}

export function mimeType(format: string) {
  if (format === 'webm') return 'video/webm'
  if (format === 'tgs') return 'application/gzip'
  return 'image/' + format
}
