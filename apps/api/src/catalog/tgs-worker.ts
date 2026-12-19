import { parentPort, workerData } from 'node:worker_threads'
import { ImageSurface, parse } from 'lottie.js'
import { maxFrames } from './media.ts'

// Parse validated JSON directly. Do not invoke loaders, expression evaluators or external assets.
const { json, positions }: { json: string; positions: number[] } = workerData
const animation = parse(json)
if (animation.totalFrames > maxFrames) throw new Error('Unexpected animation length.')
const scale = Math.min(1, 512 / Math.max(animation.width, animation.height))
const surface = new ImageSurface(
  Math.max(1, Math.round(animation.width * scale)),
  Math.max(1, Math.round(animation.height * scale)),
)
const frames = []
for (const position of positions) {
  const sample = animation.inPoint + Math.round(position * (animation.totalFrames - 1))
  frames.push(await surface.png(animation, sample))
}
parentPort?.postMessage(frames)
