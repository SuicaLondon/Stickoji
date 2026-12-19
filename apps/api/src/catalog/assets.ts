import { createRequire } from 'node:module'
import { gunzipSync } from 'node:zlib'
import { chromium } from 'playwright'
import type { AssetStorage } from '../contracts/asset-storage.js'
import { ffmpegFrames } from './ffmpeg.js'
import { createAssets as createStickerAssets, type AnimationDecoder } from './sticker-assets.js'

export { inspectAsset } from './sticker-assets.js'

// The local server retains its sandboxed Chromium decoder for TGS and APNG.
export function createAssets(source: string | AssetStorage) {
  return createStickerAssets(source, render)
}

const render: AnimationDecoder = async (bytes, format, samples) => {
  if (format === 'webm') return ffmpegFrames(bytes, format, samples)
  let player: string | undefined
  if (format === 'tgs') {
    try {
      player = createRequire(import.meta.url).resolve(
        'lottie-web/build/player/lottie_light_canvas.min.js',
      )
    } catch {
      throw new Error('TGS rendering requires lottie-web in the API workspace.')
    }
  }
  const browser = await chromium.launch({ timeout: 10000, chromiumSandbox: true }).catch(() => {
    throw new Error('Frame decoding requires a working Playwright Chromium installation.')
  })
  const timeout = setTimeout(() => void browser.close(), 15000)
  try {
    const page = await browser.newPage({ offline: true, serviceWorkers: 'block' })
    await page.route('**/*', (route) => route.abort())
    if (format === 'png') {
      // WebCodecs requires a secure context. Fulfill the document entirely in memory.
      await page.route('https://decoder.invalid/', (route) =>
        route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }),
      )
      await page.goto('https://decoder.invalid/')
    }
    if (player) await page.addScriptTag({ path: player })
    let source: string
    if (player) source = gunzipSync(bytes, { maxOutputLength: 4 * 1024 * 1024 }).toString()
    else source = bytes.toString('base64')
    const frames = await page.evaluate(
      async ({ source, format, samples }) => {
        const canvas = document.createElement('canvas')
        const ctx = canvas.getContext('2d')!
        if (format === 'tgs') {
          const data = JSON.parse(source)
          const scale = Math.min(1, 512 / Math.max(data.w, data.h))
          canvas.width = Math.max(1, Math.round(data.w * scale))
          canvas.height = Math.max(1, Math.round(data.h * scale))
          const { lottie } = window as Window &
            typeof globalThis & {
              lottie: {
                loadAnimation(options: object): {
                  goToAndStop(index: number, frame: boolean): void
                  addEventListener(event: string, fn: () => void): void
                }
              }
            }
          const animation = lottie.loadAnimation({
            renderer: 'canvas',
            autoplay: false,
            loop: false,
            rendererSettings: { context: ctx },
            animationData: data,
          })
          await new Promise<void>((resolve, reject) => {
            animation.addEventListener('DOMLoaded', resolve)
            animation.addEventListener('data_failed', () =>
              reject(new Error('Invalid TGS animation.')),
            )
          })
          return samples.map((position) => {
            animation.goToAndStop(Math.round(position * (data.op - data.ip - 1)), true)
            return canvas.toDataURL()
          })
        }
        const results = []
        const bytes = Uint8Array.from(atob(source), (c) => c.charCodeAt(0))
        const decoder = new ImageDecoder({ data: bytes, type: 'image/png' })
        await decoder.tracks.ready
        const count = decoder.tracks.selectedTrack?.frameCount ?? 0
        if (count < 2) throw new Error('Animated PNG decoding is unavailable.')
        for (const position of samples) {
          const { image } = await decoder.decode({
            frameIndex: Math.round(position * (count - 1)),
          })
          const scale = Math.min(1, 512 / Math.max(image.displayWidth, image.displayHeight))
          canvas.width = Math.max(1, Math.round(image.displayWidth * scale))
          canvas.height = Math.max(1, Math.round(image.displayHeight * scale))
          ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
          image.close()
          results.push(canvas.toDataURL())
        }
        return results
      },
      { source, format, samples },
    )
    return frames.map((frame) => Buffer.from(frame.split(',')[1], 'base64'))
  } finally {
    clearTimeout(timeout)
    await browser.close()
  }
}
