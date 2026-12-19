import { join } from 'node:path'
import sharp from 'sharp'
import { portableFrames } from './portable-frames.js'
import type { AnimationDecoder } from './sticker-assets.js'

const decode = portableFrames(join(process.cwd(), 'apps/api/dist/ffmpeg'))

export const hostedFrames: AnimationDecoder = async (bytes, format, positions) => {
  if (format !== 'webm' && format !== 'tgs') throw new Error('Unsupported hosted animation.')
  const frames = await decode(bytes, format, positions)
  if (format === 'webm') return frames
  // Unsupported Lottie effects can render as empty PNGs. Never pay to analyze a blank set.
  for (const frame of frames) {
    const { channels } = await sharp(frame).stats()
    if (channels[3]?.max !== 0) return frames
  }
  throw new Error('No visible TGS frames.')
}
