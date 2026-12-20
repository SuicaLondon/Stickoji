import { QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { job, sticker } from '../testing/fixtures'
import type { Job, Sticker } from '../types/api'
import { jobsQuery, stickersQuery } from './sync'

const client = new QueryClient()
const fetch = vi.fn<typeof globalThis.fetch>()

beforeEach(() => {
  vi.stubGlobal('fetch', fetch)
})

afterEach(() => {
  client.clear()
  fetch.mockReset()
  vi.unstubAllGlobals()
})

function reply(cursor: string, items: Job[] | Sticker[], reset = false) {
  fetch.mockResolvedValueOnce(Response.json({ cursor, items, reset }))
}

it('shares reads, keeps each list on its own cursor and starts fresh after sign-out', async () => {
  reply('j1', [job('a')], true)
  reply('s1', [], true)
  reply('s2', [sticker('b')])
  reply('j2', [])
  reply('j3', [], true)
  await Promise.all([client.fetchQuery(jobsQuery), client.fetchQuery(jobsQuery)])
  await client.fetchQuery(stickersQuery)
  await client.fetchQuery(stickersQuery)
  await client.fetchQuery(jobsQuery)
  client.removeQueries()
  await client.fetchQuery(jobsQuery)
  expect(fetch.mock.calls.map(([path, init]) => [path, JSON.parse(String(init?.body))])).toEqual([
    ['/api/jobs/sync', {}],
    ['/api/stickers/sync', {}],
    ['/api/stickers/sync', { cursor: 's1' }],
    ['/api/jobs/sync', { cursor: 'j1' }],
    ['/api/jobs/sync', {}],
  ])
})

it('applies sticker replacements in ID order and drops missing rows only on reset', async () => {
  const old = sticker('a', { summary: { text: 'Hi', description: '', tags: [] } })
  const edited = sticker('a', { manual_tags: ['hello'] })
  reply('1', [old, sticker('c')], true)
  reply('2', [sticker('b'), edited])
  reply('3', [])
  reply('4', [edited], true)
  const before = await client.fetchQuery(stickersQuery)
  const after = await client.fetchQuery(stickersQuery)
  expect(after.items).toEqual([edited, sticker('b'), sticker('c')])
  expect(after.items[2]).toBe(before.items[1])
  expect(before.items[0]).toEqual(old)
  expect((await client.fetchQuery(stickersQuery)).items).toBe(after.items)
  expect((await client.fetchQuery(stickersQuery)).items).toEqual([edited])
})

it('merges jobs newest first and breaks ties by ID without duplicating older attempts', async () => {
  const newest = job('z', { created_at: '2026-12-02T00:00:00.000Z' })
  const updated = job('b', { state: 'completed' })
  reply('1', [job('b'), job('c')], true)
  reply('2', [updated, job('a'), newest])
  const before = await client.fetchQuery(jobsQuery)
  const after = await client.fetchQuery(jobsQuery)
  expect(after.items).toEqual([newest, job('a'), updated, job('c')])
  expect(after.items[3]).toBe(before.items[1])
  expect(before.items[0].state).toBe('queued')
})

it('updates redelivery eligibility even when the cursor stays unchanged', async () => {
  const eligible = job('a', { redeliverable: true })
  const waiting = job('a', { redeliverable: false })
  reply('1', [waiting], true)
  reply('1', [eligible])
  reply('1', [eligible])
  reply('1', [])
  await client.fetchQuery(jobsQuery)
  const changed = await client.fetchQuery(jobsQuery)
  expect(changed.items).toEqual([eligible])
  expect(await client.fetchQuery(jobsQuery)).toBe(changed)
  expect((await client.fetchQuery(jobsQuery)).items).toEqual([waiting])
})

it('resumes from the last successful cursor after cancelled and failed reads', async () => {
  reply('1', [job('a')], true)
  const before = await client.fetchQuery(jobsQuery)
  fetch.mockImplementationOnce(
    (_, init) =>
      new Promise((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))
      }),
  )
  const cancelled = client.fetchQuery(jobsQuery)
  await client.cancelQueries({ queryKey: jobsQuery.queryKey })
  expect(await cancelled).toBe(before)
  expect(fetch.mock.calls[1][1]?.signal?.aborted).toBe(true)
  fetch.mockResolvedValueOnce(Response.json({ error: 'Down.' }, { status: 503 }))
  await expect(client.fetchQuery(jobsQuery)).rejects.toMatchObject({ status: 503 })
  expect(client.getQueryData(jobsQuery.queryKey)).toBe(before)
  reply('2', [job('b')])
  const after = await client.fetchQuery(jobsQuery)
  expect(fetch.mock.calls.at(-1)?.[1]?.body).toBe(JSON.stringify({ cursor: '1' }))
  expect(after.items).toEqual([job('a'), job('b')])
})
