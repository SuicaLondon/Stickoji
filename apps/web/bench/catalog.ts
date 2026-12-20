// A synthetic catalog for the dashboard benchmark: sticker sets of mixed formats, collections
// that share sets and override members, characters with bindings, a job history and a running
// batch. Everything is derived from a counter, so two runs of one size see identical data.

type JobState = 'queued' | 'running' | 'paused' | 'held' | 'failed' | 'review' | 'completed'

export type BenchSticker = {
  id: string
  digest: string
  format: string
  moving: boolean
  active_revision: string | null
  manual_tags: string[]
  telegramBacked: boolean
  summary?: { text: string; description: string; tags: string[] }
}

export type BenchJob = {
  id: string
  sticker_id: string
  attempt_id: string | null
  state: JobState
  stage: 'analysis' | 'embedding'
  attempts: number
  error: string | null
  created_at: string
  updated_at: string
  redeliverable?: boolean
}

type BenchSet = { id: string; name: string; stickers: string[]; context?: string }
type Override = { stickerId: string; mode: 'include' | 'exclude' }
type BenchCollection = { id: string; name: string; sets: string[]; overrides: Override[] }
type Binding = {
  characterId: string
  stickerId: string
  inferred: boolean
  manual: null
  linked: boolean
}

const uuid = (kind: number, n: number) =>
  `${kind.toString(16).padStart(8, '0')}-0000-4000-8000-${n.toString(16).padStart(12, '0')}`
// The catalog shows the first six digits and caches artwork by the whole digest.
const digestOf = (n: number) => n.toString(16).padStart(6, '0').padEnd(64, '0')

const setSize = 50
const collectionSize = 5
const start = Date.parse('2026-11-01T00:00:00Z')

function formatOf(n: number) {
  if (n % 7 === 3) return { format: 'webm', moving: true }
  if (n % 7 === 5) return { format: 'tgs', moving: true }
  return { format: 'webp', moving: false }
}

const letteringOf = (n: number) => {
  if (n % 3 === 0) return `word ${n}`
  return ''
}

const summaryOf = (n: number) => ({
  text: letteringOf(n),
  description: `A synthetic sticker number ${n} with a cheerful pose.`,
  tags: ['synthetic', `group-${n % 9}`],
})

export function createCatalog(size: number) {
  const stickers: BenchSticker[] = []
  for (let n = 0; n < size; n += 1) {
    stickers.push({
      id: uuid(1, n),
      digest: digestOf(n),
      ...formatOf(n),
      active_revision: null,
      manual_tags: ['favourite'].filter(() => n % 11 === 0),
      telegramBacked: true,
    })
  }

  const sets: BenchSet[] = []
  for (let s = 0; s * setSize < size; s += 1) {
    sets.push({
      id: uuid(2, s),
      name: `Synthetic set ${s + 1}`,
      stickers: stickers.slice(s * setSize, (s + 1) * setSize).map((sticker) => sticker.id),
    })
  }

  // Each collection follows its own sets and the first set of the next collection, so those
  // stickers are shared. It also excludes one shared sticker and includes one from elsewhere.
  const collections: BenchCollection[] = []
  for (let c = 0; c * collectionSize < sets.length; c += 1) {
    const own = sets.slice(c * collectionSize, (c + 1) * collectionSize)
    const next = sets[(c + 1) * collectionSize]
    const followed = [...own]
    if (next) followed.push(next)
    const overrides: Override[] = []
    if (next?.stickers[1]) overrides.push({ stickerId: next.stickers[1], mode: 'exclude' })
    const outside = stickers[(c * 97 + 13) % size]
    overrides.push({ stickerId: outside.id, mode: 'include' })
    collections.push({
      id: uuid(3, c),
      name: `Synthetic collection ${c + 1}`,
      sets: followed.map((set) => set.id),
      overrides,
    })
  }

  const characters = Array.from({ length: 12 }, (_, c) => ({
    id: uuid(4, c),
    name: `Character ${c + 1}`,
    aliases: [`alias ${c + 1}`],
    species: 'cat',
    description: 'A synthetic character.',
    visualFeatures: 'round ears',
    avatarStickerId: stickers[c % size].id,
    referenceStickerIds: [],
    collectionIds: [collections[c % collections.length].id],
    variants: [],
  }))

  const bindings: Binding[] = []
  const unidentified: { stickerId: string; revisionId: string; subjects: string[] }[] = []

  // History: half the catalog analyzed long ago, then failures, reviews, holds and pauses.
  // The newest batch covers the next 30% of the catalog and is still queued.
  const jobs: BenchJob[] = []
  let jobNumber = 0
  const errorOf = (state: JobState) => {
    if (state === 'failed') return 'Synthetic provider failure.'
    return null
  }
  const addJob = (sticker: BenchSticker, state: JobState, minutes: number) => {
    const created = new Date(start + minutes * 60_000).toISOString()
    jobs.push({
      id: uuid(5, jobNumber++),
      sticker_id: sticker.id,
      attempt_id: null,
      state,
      stage: 'analysis',
      attempts: Number(state !== 'queued'),
      error: errorOf(state),
      created_at: created,
      updated_at: created,
      redeliverable: false,
    })
  }
  const publish = (sticker: BenchSticker, n: number) => {
    sticker.active_revision = uuid(6, n)
    sticker.summary = summaryOf(n)
    if (n % 3 === 0) {
      bindings.push({
        characterId: characters[n % characters.length].id,
        stickerId: sticker.id,
        inferred: true,
        manual: null,
        linked: true,
      })
    }
    if (n % 17 === 0)
      unidentified.push({
        stickerId: sticker.id,
        revisionId: sticker.active_revision,
        subjects: ['bird'],
      })
  }

  const analyzed = Math.floor(size * 0.5)
  for (let n = 0; n < analyzed; n += 1) {
    addJob(stickers[n], 'completed', n)
    publish(stickers[n], n)
  }
  const trouble: [JobState, number][] = [
    ['failed', 0.03],
    ['review', 0.02],
    ['held', 0.01],
    ['paused', 0.01],
  ]
  let cursor = analyzed
  for (const [state, share] of trouble) {
    for (let k = 0; k < Math.max(1, Math.floor(size * share)); k += 1) {
      const sticker = stickers[cursor % size]
      addJob(sticker, state, cursor)
      if (state === 'review') publish(sticker, cursor)
      cursor += 1
    }
  }
  const batch = Math.max(20, Math.floor(size * 0.3))
  const batchStart = cursor
  const batchMinute = Math.max(10_000, batchStart)
  for (let k = 0; k < batch && cursor < size; k += 1) {
    addJob(stickers[cursor], 'queued', batchMinute)
    cursor += 1
  }
  // The API lists jobs newest first, breaking ties by ascending ID.
  jobs.sort((a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id))

  const usageRow = {
    period: '2026-11-30',
    operation: 'analysis',
    model: 'gpt-synthetic',
    outcome: 'success',
    calls: 10,
    input_tokens: 1000,
    output_tokens: 200,
    cost: 1200,
    unknown_costs: 0,
    reserved: 0,
    latency_ms: 900,
  }
  const held = jobs
    .filter((job) => job.state === 'held')
    .map((job, k) => ({
      id: uuid(7, k),
      job_id: job.id,
      keyId: null,
      operation: 'analysis',
      created_at: job.created_at,
      reserved: 5000,
    }))

  const state = {
    size,
    stickers,
    sets,
    collections,
    characters,
    bindings,
    unidentified,
    jobs,
    usage: { daily: [usageRow], monthly: [usageRow], held },
    batchStart,
    revision: size,
    clock: start + (batchMinute + 1) * 60_000,
  }
  return state
}

export type Catalog = ReturnType<typeof createCatalog>

// Effective members of each collection: followed sets plus inclusions, minus exclusions.
export function scopeOf(catalog: Catalog) {
  const setsById = new Map(catalog.sets.map((set) => [set.id, set]))
  return catalog.collections.map((collection) => {
    const members = new Set<string>()
    for (const id of collection.sets)
      for (const sticker of setsById.get(id)?.stickers ?? []) members.add(sticker)
    for (const { stickerId, mode } of collection.overrides) {
      if (mode === 'include') members.add(stickerId)
      else members.delete(stickerId)
    }
    return { collectionId: collection.id, stickerIds: [...members] }
  })
}

// One step of the running batch: the oldest `count` queued or running jobs finish and publish,
// and the next job starts running. Returns how many jobs changed.
export function advanceBatch(catalog: Catalog, count: number) {
  catalog.clock += 4000
  const now = new Date(catalog.clock).toISOString()
  const open = catalog.jobs.filter((job) => job.state === 'queued' || job.state === 'running')
  // The batch was inserted in ID order.
  const finishing = open.slice(0, count)
  const byId = new Map(catalog.stickers.map((sticker, n) => [sticker.id, { sticker, n }]))
  const bound = new Set(catalog.bindings.map((binding) => binding.stickerId))
  for (const job of finishing) {
    job.state = 'completed'
    job.stage = 'embedding'
    job.attempts = 1
    job.updated_at = now
    const entry = byId.get(job.sticker_id)
    if (!entry) continue
    entry.sticker.active_revision = uuid(6, catalog.revision++)
    entry.sticker.summary = summaryOf(entry.n)
    if (entry.n % 3 === 0 && !bound.has(entry.sticker.id))
      catalog.bindings.push({
        characterId: catalog.characters[entry.n % catalog.characters.length].id,
        stickerId: entry.sticker.id,
        inferred: true,
        manual: null,
        linked: true,
      })
  }
  const next = open[count]
  if (next && next.state === 'queued') {
    next.state = 'running'
    next.updated_at = now
  }
  return finishing.length
}

export function pendingCount(catalog: Catalog) {
  return catalog.jobs.filter((job) => job.state === 'queued' || job.state === 'running').length
}

// Retry the whole batch, as an admin would after a provider outage. Retried jobs keep their IDs.
export function requeueBatch(catalog: Catalog) {
  const now = new Date(++catalog.clock).toISOString()
  for (const job of catalog.jobs) {
    if (job.created_at !== catalog.jobs[0].created_at) continue
    job.state = 'queued'
    job.stage = 'analysis'
    job.updated_at = now
  }
}
