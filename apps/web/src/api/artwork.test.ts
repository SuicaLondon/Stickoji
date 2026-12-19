import { QueryClient } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import { artworkQuery } from './artwork'
import { assetUrl, sessionExpired } from './client'

const client = new QueryClient()
const image = () => new Response(new Blob(['sample'], { type: 'image/webp' }))

afterEach(() => {
  client.clear()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('shares a download and discards unused images after one minute or on session reset', async () => {
  vi.useFakeTimers()
  const fetch = vi.fn(async () => image())
  vi.stubGlobal('fetch', fetch)
  const query = artworkQuery('same')
  const [tile, inspector] = await Promise.all([client.fetchQuery(query), client.fetchQuery(query)])
  expect(tile).toBe(inspector)
  expect(await client.fetchQuery(query)).toBe(tile)
  expect(fetch).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(client.getQueryData(query.queryKey)).toBeUndefined()
  await client.fetchQuery(query)
  client.removeQueries()
  await client.fetchQuery(query)
  expect(fetch).toHaveBeenCalledTimes(3)
})

it('limits active downloads through the response body and skips tiles that left the viewport', async () => {
  const stream = new TransformStream<Uint8Array>()
  const fetch = vi.fn<typeof globalThis.fetch>(async () => image())
  fetch.mockResolvedValueOnce(new Response(stream.readable))
  for (let i = 1; i < 24; i++) {
    fetch.mockImplementationOnce(
      (_, init) =>
        new Promise((_, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true })
        }),
    )
  }
  vi.stubGlobal('fetch', fetch)
  const requests = Array.from({ length: 24 }, (_, i) => client.fetchQuery(artworkQuery(String(i))))
  const hidden = artworkQuery('hidden')
  const settled = Promise.allSettled([...requests, client.fetchQuery(hidden)])
  const visible = client.fetchQuery(artworkQuery('visible'))
  await client.cancelQueries({ queryKey: hidden.queryKey })
  expect(fetch).toHaveBeenCalledTimes(24)
  await stream.writable.close()
  await visible
  expect(fetch).toHaveBeenCalledTimes(25)
  expect(fetch.mock.calls.at(-1)?.[0]).toBe(assetUrl('visible'))
  await client.cancelQueries()
  await settled
})

it('expires a rejected session and allows a fresh attempt after a download error', async () => {
  const events = new EventTarget()
  const expired = vi.fn()
  events.addEventListener(sessionExpired, expired)
  vi.stubGlobal('window', events)
  const fetch = vi
    .fn<typeof globalThis.fetch>(async () => image())
    .mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockResolvedValueOnce(new Response(null, { status: 502 }))
  vi.stubGlobal('fetch', fetch)
  const query = artworkQuery('retry')
  await expect(client.fetchQuery(query)).rejects.toMatchObject({ status: 401 })
  await expect(client.fetchQuery(query)).rejects.toMatchObject({ status: 502 })
  expect(expired).toHaveBeenCalledTimes(1)
  await expect(client.fetchQuery(query)).resolves.toMatchObject({ type: 'image/webp' })
})
