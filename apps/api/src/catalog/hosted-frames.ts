import { join } from 'node:path'
import { ffmpegFrames } from './ffmpeg.js'
import type { AnimationDecoder } from './sticker-assets.js'

// The queue function ships a WebM-only binary. Never download a decoder at runtime.
export const hostedFrames: AnimationDecoder = async (bytes, format, positions) => {
  if (format !== 'webm') throw new Error('Unsupported hosted animation.')
  const executable = join(process.cwd(), 'apps/api/dist/ffmpeg')
  return ffmpegFrames(bytes, format, positions, executable)
}
