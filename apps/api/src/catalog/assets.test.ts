import { mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import sharp from 'sharp'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { createAssets } from './assets.ts'
import { hostedFrames } from './hosted-frames.js'
import { portableFrames } from './portable-frames.js'
import { createAssets as createStickerAssets } from './sticker-assets.js'

let directory: string
let assets: ReturnType<typeof createAssets>

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'sticko-media-'))
  assets = createAssets(directory)
})

afterEach(() => rm(directory, { recursive: true, force: true }))

const image = () => sharp({ create: { width: 8, height: 8, channels: 3, background: 'red' } })

it.each(['png', 'jpeg', 'gif', 'webp'] as const)(
  'preserves the original %s and produces one PNG',
  async (format) => {
    const original = await image()[format]().toBuffer()
    const [first, second] = await Promise.all([assets.stage(original), assets.stage(original)])
    expect(first).toEqual(second)
    expect(first).toMatchObject({ format, moving: false })
    expect(await readdir(directory)).toEqual([first.digest])
    expect(await createAssets(directory).read(first.digest)).toEqual(original)
    const frames = await assets.frames(first.digest)
    expect(frames).toHaveLength(1)
    expect((await sharp(frames[0]).metadata()).format).toBe('png')
  },
)

it.each(['gif', 'webp'] as const)('samples the last gesture of a moving %s', async (format) => {
  const pixels = Buffer.concat([Buffer.from([255, 0, 0]), Buffer.from([0, 0, 255])])
  const source = sharp(pixels, { raw: { width: 1, height: 2, channels: 3, pageHeight: 1 } })
  const bytes = await source[format]({ delay: [100, 100] }).toBuffer()
  const { moving, digest } = await assets.stage(bytes)
  expect(moving).toBe(true)
  const frames = await assets.frames(digest)
  expect(frames).toHaveLength(4)
  const first = await sharp(frames[0]).raw().toBuffer()
  const last = await sharp(frames[3]).raw().toBuffer()
  expect(first[0]).toBeGreaterThan(first[2])
  expect(last[2]).toBeGreaterThan(last[0])
})

it('inspects TGS metadata and WebM headers without running the animation', async () => {
  const animation = { layers: [], fr: 30, ip: 0, op: 60, w: 512, h: 512 }
  const tgs = gzipSync(JSON.stringify(animation))
  expect(await assets.stage(tgs)).toMatchObject({ format: 'tgs', moving: true })
  const header = Buffer.from('1a45dfa39f428681014282847765626d', 'hex')
  await expect(assets.stage(header)).rejects.toThrow('WebM')
  const segment = Buffer.from('185380671f43b675', 'hex')
  expect(await assets.stage(Buffer.concat([header, segment]))).toMatchObject({
    format: 'webm',
    moving: true,
  })
  await expect(assets.stage(gzipSync('{}'))).rejects.toThrow('TGS')
})

it('rejects bad media, traversal, symlink reads and modified originals', async () => {
  await expect(assets.stage(Buffer.from('not a valid sticker'))).rejects.toThrow()
  await expect(assets.stage(Buffer.alloc(10 * 1024 * 1024 + 1))).rejects.toThrow('10 MiB')
  await expect(assets.read('../secret')).rejects.toThrow('digest')
  const { digest } = await assets.stage(await image().png().toBuffer())
  const target = join(directory, digest)
  await symlink(target, join(directory, 'a'.repeat(64)))
  await expect(assets.read('a'.repeat(64))).rejects.toMatchObject({ code: 'ELOOP' })
  await writeFile(target, 'modified')
  await expect(assets.read(digest)).rejects.toThrow('mismatch')
})

it('rejects TGS network resources before storage but accepts local precompositions', async () => {
  const tgs = (fields: object) =>
    gzipSync(
      JSON.stringify({
        layers: [],
        fr: 30,
        ip: 0,
        op: 60,
        w: 512,
        h: 512,
        ...fields,
      }),
    )
  const url = 'https://track.invalid/test.png'
  for (const data of [
    { assets: [{ id: 'image_0', e: 1, p: url, w: 1, h: 1 }] },
    { assets: [{ id: 'image_1', u: url }] },
    { fonts: { list: [{ fPath: url }] } },
    { segments: [{ time: 0 }] },
  ])
    await expect(assets.stage(tgs(data))).rejects.toThrow('TGS')
  expect(await readdir(directory)).toEqual([])
  expect(await assets.stage(tgs({ assets: [{ id: 'composition', layers: [] }] }))).toMatchObject({
    format: 'tgs',
  })
})

it('can serve and inspect originals without installing an animation decoder', async () => {
  const raster = createStickerAssets(directory)
  const webp = await raster.stage(await image().webp().toBuffer())
  expect(await raster.frames(webp.digest)).toHaveLength(1)
  const bytes = gzipSync(JSON.stringify({ layers: [], fr: 30, ip: 0, op: 5, w: 64, h: 64 }))
  const { digest } = await raster.stage(bytes)
  expect(await raster.read(digest)).toEqual(bytes)
  await expect(raster.frames(digest)).rejects.toThrow('Animation decoding is unavailable')
})

it('isolates TGS decoding, samples from its in-point and bounds output dimensions', async () => {
  const portable = createStickerAssets(directory, portableFrames())
  const solid = { ty: 1, ind: 1, ip: 12, op: 13, sw: 640, sh: 320, sc: '#ff0000', ks: {} }
  const animation = { layers: [solid], fr: 30, ip: 12, op: 13, w: 640, h: 320 }
  const still = await portable.stage(gzipSync(JSON.stringify(animation)))
  const frames = await portable.frames(still.digest)
  expect(frames).toHaveLength(1)
  expect(await sharp(frames[0]).metadata()).toMatchObject({
    format: 'png',
    width: 512,
    height: 256,
  })
  const pixel = await sharp(frames[0]).resize(1, 1).raw().toBuffer()
  expect([...pixel]).toEqual([255, 0, 0, 255])
  const long = await portable.stage(gzipSync(JSON.stringify({ ...animation, op: 193 })))
  await expect(portable.frames(long.digest)).rejects.toThrow('Unexpected animation length')
})

it('rejects fully transparent TGS samples before hosted inference', async () => {
  const hosted = createStickerAssets(directory, hostedFrames)
  const empty = { layers: [], fr: 30, ip: 0, op: 6, w: 32, h: 32 }
  const { digest } = await hosted.stage(gzipSync(JSON.stringify(empty)))
  await expect(hosted.frames(digest)).rejects.toThrow('No visible TGS frames')
})

it('rejects unverified content before calling a decoder', async () => {
  const bytes = gzipSync(JSON.stringify({ layers: [], fr: 30, ip: 0, op: 5, w: 64, h: 64 }))
  let decodes = 0
  const remote = createStickerAssets({ read: async () => bytes }, async () => {
    decodes++
    return []
  })
  await expect(remote.frames('a'.repeat(64))).rejects.toThrow('digest mismatch')
  expect(decodes).toBe(0)
})
