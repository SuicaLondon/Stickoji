import { afterEach, expect, it, vi } from 'vitest'
import { abortRequests, get } from './client'

afterEach(() => vi.unstubAllGlobals())

it('rejects a read whose account changes while its body arrives', async () => {
  let started = () => {}
  const arriving = new Promise<void>((resolve) => {
    started = resolve
  })
  vi.stubGlobal('fetch', async (_url: string, { signal }: RequestInit) => {
    const pull = (body: ReadableStreamDefaultController) => {
      signal!.addEventListener('abort', () => body.error(signal!.reason))
      started()
    }
    return new Response(new ReadableStream({ pull }))
  })
  const read = get('/characters')
  await arriving
  abortRequests()
  // An empty answer would be stored for the next account as its characters.
  await expect(read).rejects.toThrow('API unreachable.')
})
