import type { Page } from '@playwright/test'
import { analysis, character, collection, sticker, stickerSet } from '../src/testing/fixtures'
import type { Job, PostResponse, Revision } from '../src/types/api'
import { api, expect, mockSync } from './test'

// Sticker "cat" reaches "Daily replies" through its set. Sticker "dog" is in no collection.
const records = () => ({
  '/auth/session': { mode: 'local', account: null } as unknown,
  '/stickers': [sticker('cat', { active_revision: 'r1', manual_tags: ['ours'] }), sticker('dog')],
  '/sets': [{ ...stickerSet('cats', ['cat'], 'Cats'), context: 'Cats note' }],
  '/collections': [
    collection('daily', { name: 'Daily replies', sets: ['cats'], context: 'Daily note' }),
  ],
  '/scope': [{ collectionId: 'daily', stickerIds: ['cat'] }],
  '/characters': [character('mochi', { name: 'Mochi' })],
  '/stickers/history': [
    {
      id: 'r1',
      active: true,
      created_at: '2026-12-01T00:00:00Z',
      model: 'simulated',
      prompt_version: '1',
      embedding_model: 'simulated',
      data: analysis({ description: 'A cat waves.' }),
    },
  ] as Revision[],
  '/stickers/reviews': [] as PostResponse<'/stickers/reviews'>,
  '/jobs': [] as Job[],
  '/usage': { daily: [], monthly: [], held: [] },
  '/settings': { budget: 0, toolLimit: 6, dailySearchLimit: 20 },
  '/admins': { ownerIds: ['456'], adminIds: [], profiles: [] },
})

// A dashboard answered by mocks alone, for tests where another admin changes a record, a request
// fails or an answer is malformed. It leaves the database the other specs share untouched.
// Change the returned records in place and the next read serves them. Routes added later win.
export async function mockDashboard(page: Page) {
  const served = records()
  await page.route(api + '/**', (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api', '')
    // The job stream never answers: anything but an event stream is logged as an error.
    if (path === '/jobs/events') return
    if (path.startsWith('/assets/'))
      return route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg"/>',
      })
    return route.fulfill({ json: served[path as keyof typeof served] ?? [] })
  })
  await mockSync(page, 'jobs', served['/jobs'])
  await mockSync(page, 'stickers', served['/stickers'])
  return served
}

// The tab comes back to the front, which refreshes what it shows. A read already under way would
// answer with older data and swallow the event, so this repeats until a new one starts.
export async function refocus(page: Page, path: string) {
  await expect(async () => {
    // Awaited together: a wait that ended while the event was still on its way would fail the test
    // at once instead of repeating this.
    const [started] = await Promise.all([
      page.waitForRequest(api + path, { timeout: 500 }),
      page.evaluate(() => window.dispatchEvent(new Event('visibilitychange'))),
    ])
    await (await started.response())!.finished()
  }).toPass()
}

// Answers to this path wait until the returned function runs.
export async function hold(page: Page, path: string) {
  let release = () => {}
  const waiting = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(api + path, async (route) => {
    await waiting
    return route.fallback()
  })
  return release
}

// Requests to this path fail until the returned route is disposed of.
export const fail = (page: Page, path: string, status = 503) =>
  page.route(api + path, (route) => route.fulfill({ status, json: { error: 'Down.' } }))
