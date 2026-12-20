// Test-only API for browser tests: a disposable schema in sticko_test, temporary assets, a
// deterministic provider and simulated Telegram sets, on port 4311. Never touches the
// development or walkthrough data.
import { serve } from '@hono/node-server'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { createRuntime } from './bootstrap.js'
import { createAssets } from './catalog/assets.js'
import { dimensions, type Analysis, type Provider } from './contracts/inference.js'
import { createTelegramClient } from './platform/telegram/client.js'
import type { TelegramIntakeOptions } from './services/telegram-imports.js'
import { dockerFixture } from './testing/docker-fixture.js'
import { seedLegacyCatalog } from './testing/legacy-catalog.js'
import { simulatedTelegram } from './testing/simulated-telegram.js'

// Each fixture's dominant color decides its analysis, so tests know what to search for.
// Magenta simulates an uncertain charge (held) and gray a failed provider response.
const scenes: Record<string, Omit<Analysis, 'motion'>> = {
  yellow: {
    description: 'A smiling yellow cat lounging lazily.',
    text: 'ごろごろ',
    characters: ['cat'],
    actions: ['lounging'],
    emotions: ['relaxed'],
    intent: ['taking it easy'],
    tags: ['cat', 'lazy'],
  },
  blue: {
    description: 'A blue penguin bowing politely to say thanks.',
    text: '謝謝你',
    characters: ['penguin'],
    actions: ['bowing'],
    emotions: ['grateful'],
    intent: ['thanking someone'],
    tags: ['penguin', 'thanks'],
  },
  red: {
    description: 'A ripe red strawberry with green leaves.',
    text: '',
    characters: [],
    actions: [],
    emotions: [],
    intent: ['sharing food'],
    tags: ['fruit', 'strawberry'],
  },
  green: {
    description: 'A green frog waving goodbye with one hand.',
    text: 'Bye!',
    characters: ['frog'],
    actions: ['waving'],
    emotions: ['cheerful'],
    intent: ['saying farewell'],
    tags: ['frog', 'goodbye'],
  },
}

async function dominant(image: Buffer) {
  const { data, info } = await sharp(image)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const sum = [0, 0, 0]
  let count = 0
  for (let i = 0; i < data.length; i += info.channels) {
    const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]]
    if (a < 128 || (r > 230 && g > 230 && b > 230)) continue
    sum[0] += r
    sum[1] += g
    sum[2] += b
    count++
  }
  const [r, g, b] = sum.map((value) => value / Math.max(count, 1))
  if (Math.max(r, g, b) - Math.min(r, g, b) < 40) return 'gray'
  if (r > 150 && b > 150 && g < 120) return 'magenta'
  if (r > 150 && g > 150 && b < 120) return 'yellow'
  if (b >= r && b >= g) return 'blue'
  if (g >= r) return 'green'
  return 'red'
}

// Bag-of-words vectors: shared words make texts similar, so vector search is meaningful.
function vector(text: string) {
  const value = Array<number>(dimensions).fill(0)
  value[dimensions - 1] = 0.05
  for (const word of text.toLowerCase().match(/\p{L}+/gu) ?? []) {
    value[createHash('sha256').update(word).digest().readUInt16BE(0) % (dimensions - 1)] += 1
  }
  const norm = Math.hypot(...value)
  return value.map((item) => item / norm)
}

const unavailable = () => Object.assign(new Error('Simulated outage'), { statusCode: 401 })

export const fakeProvider: Provider = {
  async draftCharacter() {
    return {
      value: {
        aliases: [],
        species: 'cat',
        description: 'Simulated character profile.',
        visualFeatures: 'yellow',
      },
      inputTokens: 500,
      outputTokens: 60,
    }
  },
  async analyze(images, context) {
    const color = await dominant(images[0])
    if (color === 'magenta')
      throw Object.assign(new Error('Simulated timeout'), { statusCode: 503 })
    if (color === 'gray') throw new Error('Simulated invalid response')
    let motion: Analysis['motion'] = null
    if (images.length > 1) motion = 'Bounces up and down, then settles.'
    let setContext: string | undefined
    if (context?.generate) setContext = `Recurring cartoon animals in ${context.generate.name}.`
    const scene = scenes[color]
    const matches = scene.characters.map((species) =>
      context?.candidates?.find(
        (c) => c.species.toLowerCase() === species && c.visualFeatures === color,
      ),
    )
    const characters = scene.characters.map((species, index) => matches[index]?.name ?? species)
    const characterIds = matches.map((c) => c?.id ?? null)
    return {
      value: { ...scene, characters, characterIds, motion },
      setContext,
      inputTokens: 1200,
      outputTokens: 180,
    }
  },
  async embed(text) {
    if (text.includes('outage')) throw unavailable()
    return { value: vector(text), inputTokens: text.split(/\s+/).length, outputTokens: 0 }
  },
  // Searches descriptions, then vectors. "outage" fails the agent; "exhaust" never stops,
  // so the per-turn tool limit is what ends the turn.
  async decide({ query, remaining, history }) {
    if (query.includes('outage')) throw unavailable()
    const measured = { inputTokens: 300, outputTokens: 40 }
    if (query.includes('exhaust')) {
      const calls = [1, 2, 3].map((n) => ({ mode: 'description' as const, query: `${query} ${n}` }))
      return {
        value: { calls: calls.slice(0, remaining), ids: [], clarification: null },
        ...measured,
      }
    }
    const ids = history.flatMap((call) => call.results.map((result) => result.id))
    if (ids.length || history.length >= 2)
      return { value: { calls: [], ids, clarification: 'Which character?' }, ...measured }
    let mode: 'vector' | 'description' = 'description'
    if (history.length) mode = 'vector'
    return { value: { calls: [{ mode, query }], ids: [], clarification: null }, ...measured }
  },
}

let provider = fakeProvider
let providerMode = 'simulated'
if (process.argv.includes('--live')) {
  provider = (await import('./platform/provider.js')).provider
  providerMode = 'live'
}
// Telegram is simulated unless --live-telegram asks for the Bot API with the local token. A live
// set is never cleared for analysis here, so importing it queues no paid work.
let telegram: TelegramIntakeOptions = {
  client: simulatedTelegram(),
}
let telegramMode = 'simulated'
if (process.argv.includes('--live-telegram')) {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim()
  if (!token) throw new Error('Set TELEGRAM_BOT_TOKEN in .env to use --live-telegram.')
  telegram = { client: createTelegramClient(token) }
  telegramMode = 'live'
}
// Concurrent suites and interrupted runs must never delete one another's data.
const directory = await mkdtemp(join(tmpdir(), 'stickoji-e2e-'))
const { db, dispose } = await dockerFixture('e2e_')
const assets = createAssets(directory)
const { app, worker } = createRuntime(db, assets, provider, telegram)
if (providerMode === 'simulated' && telegramMode === 'simulated') {
  const fixtures = {
    cats: { name: 'Cats', files: ['cat.png'], analyze: true },
    penguin: { files: ['penguin.webp'], analyze: true },
    motion: { name: 'Motion', files: ['frog.gif', 'penguin.webm', 'sun.tgs', 'strawberry.jpg'] },
    trouble: { name: 'Trouble', files: ['broken.png', 'held.png'], analyze: true },
    budget: { name: 'Budget', files: ['penguin.webm'], analyze: true },
  }
  app.post('/__test/catalog/:fixture', async (c) => {
    const name = c.req.param('fixture')
    if (!Object.hasOwn(fixtures, name)) return c.notFound()
    const fixture = fixtures[name as keyof typeof fixtures]
    const originals = await Promise.all(
      fixture.files.map((file) =>
        readFile(new URL(`../../web/e2e/fixtures/${file}`, import.meta.url)),
      ),
    )
    const result = await seedLegacyCatalog(db, assets, originals, fixture)
    worker.wake()
    return c.json(result)
  })
}
const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 4311 }, () =>
  console.log(
    `Stickoji e2e API (${providerMode} provider, ${telegramMode} Telegram): http://127.0.0.1:4311/docs`,
  ),
)
const stop = new AbortController()
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    stop.abort()
    server.close()
  })
}
await worker.run(stop.signal)
await dispose()
await rm(directory, { recursive: true, force: true })
