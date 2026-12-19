import { Worker } from 'node:worker_threads'
import { gunzipSync } from 'node:zlib'
import { ffmpegFrames } from './ffmpeg.js'
import type { AnimationDecoder } from './sticker-assets.js'

// Use only in the isolated media runtime. Keep the interactive API free of decoder dependencies.
export function portableFrames(ffmpegPath = 'ffmpeg'): AnimationDecoder {
  return async (bytes, format, positions) => {
    if (format !== 'tgs') return ffmpegFrames(bytes, format, positions, ffmpegPath)
    // inspectMedia has rejected remote resources. Pass only a bounded animation to the worker.
    const json = gunzipSync(bytes, { maxOutputLength: 4 * 1024 * 1024 }).toString()
    const worker = new Worker(new URL('./tgs-worker.ts', import.meta.url), {
      workerData: { json, positions },
      resourceLimits: { maxOldGenerationSizeMb: 96 },
      execArgv: ['--experimental-strip-types'],
      env: {},
    })
    const timeout = setTimeout(() => void worker.terminate(), 15000)
    try {
      const frames = await new Promise<Uint8Array[]>((resolve, reject) => {
        worker.once('message', resolve)
        worker.once('error', reject)
        worker.once('exit', () => reject(new Error('TGS rendering stopped.')))
      })
      return frames.map((frame) => Buffer.from(frame))
    } finally {
      clearTimeout(timeout)
      await worker.terminate()
    }
  }
}
