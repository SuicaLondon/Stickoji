import type { Locator, Page } from '@playwright/test'
import { job } from '../src/testing/fixtures'
import type { Job } from '../src/types/api'
import { mockDashboard } from './mock-api'
import { api, expect, mockSync, test } from './test'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

const shows = (page: Page, title: string) =>
  expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText(title)

const back = (page: Page) => page.goBack()
const pressEscape = (page: Page) => page.keyboard.press('Escape')

async function answer(page: Page, name: 'Keep editing' | 'Discard changes') {
  const question = page.getByRole('dialog', { name: 'Discard your changes?' })
  await expect(question).toBeVisible()
  await question.getByRole('button', { name }).click()
  await expect(question).toBeHidden()
  // The browser reports a frame late that the question closed.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)))
}

// A form that can hold unsaved edits.
type Form = {
  hash: string
  open?: (page: Page) => Promise<void>
  type: (page: Page, text: string) => Promise<void>
  holds: (page: Page, text: string) => Promise<void>
  save: (page: Page) => Promise<void>
}
const textIn = (field: (page: Page) => Locator) => ({
  type: (page: Page, text: string) => field(page).fill(text),
  holds: (page: Page, text: string) => expect(field(page)).toHaveValue(text),
})
const forms = {
  tags: {
    hash: '#/library?sticker=cat',
    type: async (page, text) => {
      await page.getByRole('textbox', { name: 'Add a tag' }).fill(text)
      await button(page, 'Add tag').click()
    },
    holds: (page, text) => expect(button(page, 'Remove tag ' + text)).toBeVisible(),
    save: (page) => button(page, 'Save tags').click(),
  },
  review: {
    hash: '#/library?sticker=cat&analysis=review',
    open: (page) => button(page, 'Correct Description').click(),
    ...textIn((page) => page.getByRole('textbox', { name: 'Your correction to Description' })),
    save: (page) => button(page, 'Save as proposal').click(),
  },
} satisfies Record<string, Form>

// Opens the queue of a dashboard that keeps what is saved, as the API does. Returns every write
// the API has received.
async function dashboard(page: Page, jobs: Job[] = []) {
  const server = await mockDashboard(page)
  await mockSync(page, 'jobs', jobs)
  server['/auth/session'] = { mode: 'telegram', account: { userId: '456', role: 'owner' } }
  const [cat] = server['/stickers']
  const writes: Record<string, (body: Record<string, unknown>) => unknown> = {
    '/stickers/tags': ({ tags }) => Object.assign(cat, { manual_tags: tags }),
    '/stickers/reviews/edit': () => job('j1', { sticker_id: 'cat', state: 'review' }),
    '/jobs/retry-batch': () => {
      for (const item of jobs) item.state = 'queued'
      return { accepted: jobs.length, unconfirmed: 0, skipped: 0 }
    },
    '/analysis/confirm': ({ stickerIds }) => ({ stickerIds, queued: 1 }),
  }
  const received: string[] = []
  for (const [path, write] of Object.entries(writes))
    await page.route(api + path, (route) => {
      const request = route.request()
      received.push(`${path} ${request.postData()}`)
      return route.fulfill({ json: write(request.postDataJSON()) })
    })
  await page.goto('/#/queue')
  return received
}

// Opens an address without loading the page again, as `goto` does if it is there already.
const go = (page: Page, hash: string) =>
  page.evaluate((to) => {
    window.location.hash = to
  }, hash)

// Opens the form from the queue, so Back leads there, and types into it.
async function edit(page: Page, { hash, open, type }: Form, text: string) {
  await go(page, '#/queue')
  await shows(page, 'Analysis queue')
  await go(page, hash)
  await open?.(page)
  await type(page, text)
}

// Takes the browser offline until the returned function runs.
async function disconnect(page: Page) {
  // Mocks answer offline too, unlike the network.
  const outage = await page.route(api + '/**', (route) => route.abort())
  const heard = await page.evaluateHandle(() => ({
    offline: new Promise<void>((resolve) =>
      window.addEventListener('offline', () => resolve(), { once: true }),
    ),
  }))
  await page.context().setOffline(true)
  await heard.evaluate(({ offline }) => offline)
  return async () => {
    await outage.dispose()
    // Anything that waited for the network goes out before the page refreshes its lists.
    const refreshed = page.waitForResponse(api + '/jobs/sync')
    await page.context().setOffline(false)
    await (await refreshed).finished()
  }
}

for (const [name, form] of [
  ['a review correction', forms.review],
  ['manual tags, which are read again first', forms.tags],
] as const)
  test(`a save made offline fails at once and is never sent later: ${name}`, async ({ page }) => {
    const received = await dashboard(page)
    await edit(page, form, 'Dropped')
    const reconnect = await disconnect(page)
    await form.save(page)
    await expect(page.getByRole('alert')).toHaveText('The local API is not reachable.')
    await form.holds(page, 'Dropped')
    await back(page)
    await answer(page, 'Discard changes')
    await shows(page, 'Analysis queue')
    await reconnect()
    expect(received).toEqual([])

    await edit(page, form, 'Mine')
    await form.save(page)
    await expect.poll(() => received).toEqual([expect.stringContaining('Mine')])
    expect(received.join()).not.toContain('Dropped')
  })

// Work that costs money once an admin confirms it in a dialog.
const paid = {
  'a batch retry': {
    hash: '#/queue',
    opener: 'Retry all (2)',
    confirm: 'Retry',
    done: 'Added 2 jobs back to the queue.',
  },
  'an analysis': {
    hash: '#/library?sticker=dog',
    opener: /^Start analysis/,
    confirm: 'Queue analysis',
    done: 'Analysis queued.',
  },
}
for (const [name, { hash, opener, confirm, done }] of Object.entries(paid))
  test(`${name} confirmed offline fails at once, and is paid for only when asked for again`, async ({
    page,
  }) => {
    const received = await dashboard(page, [
      job('failed', { sticker_id: 'cat', state: 'failed' }),
      job('paused', { sticker_id: 'cat', state: 'paused' }),
    ])
    await page.route(api + '/analysis/preview', (route) =>
      route.fulfill({ json: { stickerIds: ['dog'], estimatedMicros: 100 } }),
    )
    const dialog = page.getByRole('dialog')
    const pay = dialog.getByRole('button', { name: confirm, exact: true })
    async function ask() {
      await go(page, hash)
      await page.getByRole('main').getByRole('button', { name: opener }).click()
      await expect(dialog).toContainText('$')
    }

    await ask()
    const reconnect = await disconnect(page)
    await pay.click()
    await expect(dialog.getByRole('alert')).toBeVisible()
    await pressEscape(page)
    await expect(dialog).toBeHidden()
    await go(page, '#/collections')
    await shows(page, 'Collections')
    await reconnect()
    expect(received).toEqual([])

    await ask()
    await pay.click()
    await expect(page.getByText(done)).toBeVisible()
    expect(received).toHaveLength(1)
  })
