import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { gzipSync } from 'node:zlib'

const root = resolve('.vercel/output/functions/api')
assert.equal(existsSync(resolve(root, 'index.func/apps/api/dist/ffmpeg')), false)
assert.equal(
  existsSync(resolve(root, 'index.func/apps/api/dist/api/src/catalog/tgs-worker.js')),
  false,
)
process.chdir(resolve(root, 'analysis.func'))
const config = JSON.parse(readFileSync('.vc-config.json', 'utf8'))
const architectures = { x64: 'x86_64', arm64: 'arm64' }
assert.equal(config.architecture ?? 'x86_64', architectures[process.arch])
const size = Number(execFileSync('du', ['-sk', '.'], { encoding: 'utf8' }).split(/\s/)[0]) * 1024
assert.ok(size < 250_000_000, 'Analysis function exceeds 250 MB')

// Encode a synthetic clip with the runner's FFmpeg. The bundled decoder has no VP9 encoder.
const colors = [
  [255, 0, 0],
  [0, 255, 0],
  [0, 0, 255],
  [255, 255, 0],
]
const pixels = Buffer.alloc(32 * 32 * 4 * colors.length)
for (const [frame, rgb] of colors.entries()) {
  for (let i = 0; i < 32 * 32; i++) {
    if (i % 32 < 16) pixels.set([...rgb, 255], (frame * 32 * 32 + i) * 4)
  }
}
const video = execFileSync(
  'ffmpeg',
  [
    '-nostdin',
    '-loglevel',
    'error',
    '-f',
    'rawvideo',
    '-pixel_format',
    'rgba',
    '-s',
    '32x32',
    '-framerate',
    '4',
    '-i',
    'pipe:0',
    '-c:v',
    'libvpx-vp9',
    '-auto-alt-ref',
    '0',
    '-lossless',
    '1',
    '-pix_fmt',
    'yuva420p',
    '-f',
    'webm',
    'pipe:1',
  ],
  { input: pixels },
)

// A self-contained TGS with a nonzero in-point and the same transparent right half.
const layers = colors.map((rgb, i) => ({
  ty: 1,
  ind: i + 1,
  ip: i + 3,
  op: i + 4,
  sw: 16,
  sh: 32,
  sc: '#' + Buffer.from(rgb).toString('hex'),
  ks: {},
}))
const tgs = gzipSync(JSON.stringify({ layers, fr: 30, ip: 3, op: 7, w: 32, h: 32 }))

// Exercise the exact code, native libraries and executable that Vercel receives.
const require = createRequire(resolve('apps/api/package.json'))
// A dependency resolved from the parent checkout would be missing at runtime.
for (const name of ['sharp', 'lottie.js']) {
  assert.ok(require.resolve(name).startsWith(process.cwd() + '/'), `Missing bundled ${name}`)
}
const sharp = require('sharp')
const catalog = resolve('apps/api/dist/api/src/catalog')
const { hostedFrames } = await import(`${catalog}/hosted-frames.js`)
const { createAssets, inspectAsset } = await import(`${catalog}/sticker-assets.js`)
for (const bytes of [video, tgs]) {
  const { digest } = await inspectAsset(bytes)
  const assets = createAssets({ read: async () => bytes }, hostedFrames)
  const frames = await assets.frames(digest)
  assert.equal(frames.length, 4)
  for (const [i, frame] of frames.entries()) {
    const { data, info } = await sharp(frame).raw().toBuffer({ resolveWithObject: true })
    assert.equal(info.channels, 4)
    assert.ok(colors[i].every((value, channel) => Math.abs(data[channel] - value) < 16))
    assert.equal(data[3], 255)
    assert.equal(data[info.width * 4 - 1], 0)
  }
}
console.log(
  `Analysis function ${size} bytes. Both WebM and TGS produced four ordered frames with transparency.`,
)
