import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { gzipSync } from 'node:zlib'
import sharp from 'sharp'
import { expect, it } from 'vitest'
import { createAssets } from './assets.ts'
import { portableFrames } from './portable-frames.js'
import { createAssets as createStickerAssets } from './sticker-assets.js'

const colors = ['#ff0000', '#00ff00', '#0000ff', '#ffff00']

// Four full 8 x 8 RGB frames with the same colors as the TGS and video samples.
const apng = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAACGFjVEwAAAAEAAAAAHzNZtAAAAAaZmNUTAAAAAAAAAAIAAAACAAAAAAAAAAAAAEACgAA8k66YgAAABJJREFUeJxj+M/AgBVhFx20EgAo/z/BbuzfYQAAABpmY1RMAAAAAQAAAAgAAAAIAAAAAAAAAAAAAQAKAABpPVC2AAAAFGZkQVQAAAACeJxjYPjPgB0NLQkA6TA/wZeS/Q4AAAAaZmNUTAAAAAMAAAAIAAAACAAAAAAAAAAAAAEACgAAhKuDXwAAABRmZEFUAAAABHicY2Bg+I8DDSkJAKlwP8HR7NP7AAAAGmZjVEwAAAAFAAAACAAAAAgAAAAAAAAAAAABAAoAAGlh8SUAAAAWZmRBVAAAAAZ4nGP4/58BK8IuOmglABF2f4ERZQgZAAAAAElFTkSuQmCC',
  'base64',
)

const tgs = gzipSync(
  JSON.stringify({
    v: '5.7.4',
    fr: 30,
    ip: 0,
    op: 4,
    w: 512,
    h: 512,
    assets: [],
    layers: colors.map((sc, i) => ({
      ty: 1,
      ind: i + 1,
      ip: i,
      op: i + 1,
      st: 0,
      sr: 1,
      sw: 512,
      sh: 512,
      sc,
      ks: {
        o: { a: 0, k: 100 },
        r: { a: 0, k: 0 },
        p: { a: 0, k: [0, 0, 0] },
        a: { a: 0, k: [0, 0, 0] },
        s: { a: 0, k: [100, 100, 100] },
      },
    })),
  }),
)

async function webm(directory: string) {
  const images = await Promise.all(
    colors.map((background) =>
      sharp({ create: { width: 32, height: 32, channels: 3, background } })
        .jpeg()
        .toBuffer(),
    ),
  )
  const input = join(directory, 'frames.mjpeg')
  const output = join(directory, 'clip.webm')
  await writeFile(input, Buffer.concat(images))
  await promisify(execFile)('ffmpeg', [
    '-nostdin',
    '-loglevel',
    'error',
    '-f',
    'image2pipe',
    '-vcodec',
    'mjpeg',
    '-i',
    input,
    '-vcodec',
    'libvpx-vp9',
    output,
  ])
  return readFile(output)
}

it.runIf(process.env.LIVE_MEDIA === '1').each(['tgs', 'png', 'webm'])(
  'renders the four ordered colors of a real %s animation',
  async (format) => {
    const dir = await mkdtemp(join(tmpdir(), 'stickoji-render-'))
    try {
      let assets = createAssets(dir)
      if (process.env.PORTABLE_MEDIA === '1') assets = createStickerAssets(dir, portableFrames())
      let bytes = tgs
      if (format === 'png') bytes = apng
      if (format === 'webm') bytes = await webm(dir)
      const { digest, moving } = await assets.stage(bytes)
      expect(moving).toBe(true)
      const frames = await assets.frames(digest)
      expect(frames).toHaveLength(4)
      for (const [i, frame] of frames.entries()) {
        const pixel = await sharp(frame).resize(1, 1).removeAlpha().raw().toBuffer()
        const expected = Buffer.from(colors[i].slice(1), 'hex')
        for (let c = 0; c < 3; c++) expect(Math.abs(pixel[c] - expected[c])).toBeLessThan(16)
      }
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  },
  30000,
)
