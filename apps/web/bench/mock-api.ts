import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Page, Route } from '@playwright/test'
import { syncFeed } from '../e2e/sync'
import { scopeOf, type Catalog } from './catalog'

const fixture = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../e2e/fixtures/${name}`, import.meta.url)))
const art = {
  webp: { body: fixture('penguin.webp'), type: 'image/webp' },
  webm: { body: fixture('penguin.webm'), type: 'video/webm' },
  tgs: { body: fixture('sun.tgs'), type: 'application/octet-stream' },
}

export type Traffic = {
  requests: number
  bytes: number
  byPath: Record<string, { requests: number; bytes: number }>
}

export const emptyTraffic = (): Traffic => ({ requests: 0, bytes: 0, byPath: {} })

// The API's job listing has no `updated_at`. The benchmark keeps it only to drive the batch.
function publicJob(job: Catalog['jobs'][number]) {
  const { updated_at, ...listed } = job
  void updated_at
  return listed
}

// Answers every API request the dashboard makes from the synthetic catalog, as the owner of a
// production deployment. Counts each JSON response and its size. Artwork is not counted.
export async function mockApi(page: Page, catalog: Catalog, traffic: { current: Traffic }) {
  const jobs = syncFeed(catalog.jobs, (job) => job.updated_at)
  const stickers = syncFeed(catalog.stickers, (sticker) => sticker.active_revision)
  const json = (route: Route, path: string, body: unknown) => {
    const text = JSON.stringify(body)
    const bytes = Buffer.byteLength(text)
    const totals = traffic.current
    totals.requests += 1
    totals.bytes += bytes
    const entry = (totals.byPath[path] ??= { requests: 0, bytes: 0 })
    entry.requests += 1
    entry.bytes += bytes
    return route.fulfill({ status: 200, contentType: 'application/json', body: text })
  }

  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url())
    const path = url.pathname.replace(/^\/api/, '')
    const method = route.request().method()

    if (path.startsWith('/assets/')) {
      const digest = path.split('/')[2]
      const sticker = catalog.stickers.find((item) => item.digest === digest)
      const preview = path.endsWith('/preview')
      let file = art.webp
      if (!preview && (sticker?.format === 'webm' || sticker?.format === 'tgs'))
        file = art[sticker.format]
      const { body, type } = file
      return route.fulfill({ status: 200, contentType: type, body })
    }
    if (method === 'GET') {
      switch (path) {
        case '/auth/session':
          return json(route, path, { mode: 'telegram', account: { userId: '1', role: 'owner' } })
        case '/stickers':
          return json(route, path, catalog.stickers)
        case '/jobs':
          return json(route, path, catalog.jobs.map(publicJob))
        case '/sets':
          return json(route, path, catalog.sets)
        case '/collections':
          return json(route, path, catalog.collections)
        case '/scope':
          return json(route, path, scopeOf(catalog))
        case '/characters':
          return json(route, path, catalog.characters)
        case '/characters/bindings':
          return json(route, path, catalog.bindings)
        case '/characters/unidentified':
          return json(route, path, catalog.unidentified)
        case '/usage':
          return json(route, path, catalog.usage)
        case '/settings':
          return json(route, path, { budget: 50_000_000, toolLimit: 6, dailySearchLimit: 20 })
        case '/admins':
          return json(route, path, { ownerIds: ['1'], adminIds: ['2'], profiles: [] })
        case '/admins/invitations':
          return json(route, path, [])
        case '/admins/profile':
          return json(route, path, { displayName: 'Synthetic', username: null, photo: null })
        case '/openai-keys':
          return json(route, path, { items: [], encryptionReady: true, environmentActive: true })
        case '/audit':
          return json(route, path, { items: [], nextBefore: null })
      }
    }
    if (method === 'POST' && path === '/jobs/sync') {
      const changes = jobs(route.request().postDataJSON().cursor)
      return json(route, path, { ...changes, items: changes.items.map(publicJob) })
    }
    if (method === 'POST' && path === '/stickers/sync')
      return json(route, path, stickers(route.request().postDataJSON().cursor))
    if (method === 'POST' && path === '/jobs/retry') {
      const { id } = route.request().postDataJSON() as { id: string }
      const job = catalog.jobs.find((item) => item.id === id)
      if (!job) return json(route, path, {})
      job.state = 'queued'
      job.updated_at = new Date(++catalog.clock).toISOString()
      return json(route, path, publicJob(job))
    }
    if (method === 'POST' && path === '/stickers/reviews') return json(route, path, [])
    if (method === 'POST' && path === '/stickers/history') return json(route, path, [])
    if (method === 'POST' && path === '/scope') {
      const { collections } = route.request().postDataJSON() as { collections: string[] }
      const ids = new Set(
        scopeOf(catalog)
          .filter((row) => collections.includes(row.collectionId))
          .flatMap((row) => row.stickerIds),
      )
      return json(route, path, {
        selectionRequired: collections.length === 0,
        stickerIds: [...ids],
      })
    }
    return json(route, path, {})
  })
}
