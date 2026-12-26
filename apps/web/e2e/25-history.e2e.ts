import type { Page } from '@playwright/test'
import { character } from '../src/testing/fixtures'
import { hold, mockDashboard, refocus } from './mock-api'
import { expect, test } from './test'

// A browser without the Navigation API, where a page cannot name an entry of the tab's history.
test.beforeEach(({ page }) =>
  page.addInitScript(() => Object.defineProperty(window, 'navigation', { value: undefined })),
)

const form = '#/characters?character=bao&edit=profile'
const field = (page: Page) => page.getByRole('textbox', { name: 'Description' })
const question = (page: Page) => page.getByRole('dialog', { name: 'Discard your changes?' })

async function answer(page: Page, name: 'Keep editing' | 'Discard changes') {
  await expect(question(page)).toBeVisible()
  await question(page).getByRole('button', { name }).click()
  await expect(question(page)).toBeHidden()
  // The browser reports a frame late that the question closed.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)))
}

const shows = (page: Page, title: string) =>
  expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText(title)

// Opens an address as the tab's next page. A reload makes the page forget how the tab got there.
async function visit(page: Page, hash: string, title: string, reload = false) {
  await page.goto('/' + hash)
  await shows(page, title)
  if (!reload) return
  await page.reload()
  await shows(page, title)
}

// The tab's history as the browser itself keeps it, and which entry is open.
async function trail(page: Page) {
  const client = await page.context().newCDPSession(page)
  const { currentIndex, entries } = await client.send('Page.getNavigationHistory')
  await client.detach()
  return { at: currentIndex, entries: entries.map(({ id, url }) => `${id} ${new URL(url).hash}`) }
}

type Server = Awaited<ReturnType<typeof mockDashboard>>
// Opens the three pages before the form. `titles` are those of the last two, the nearest first.
type Journey = {
  open: (page: Page, server: Server) => Promise<void>
  titles: [string, string]
  reload?: boolean
}

// The first and the last have the same address, so an address does not tell which entry is meant.
async function openThree(page: Page, reload?: boolean) {
  await visit(page, '#/queue', 'Analysis queue', reload)
  await visit(page, '#/collections', 'Collections', reload)
  await visit(page, '#/queue', 'Analysis queue', reload)
}
const opened: Journey = {
  open: (page) => openThree(page),
  titles: ['Analysis queue', 'Collections'],
}
const reloaded: Journey = { ...opened, open: (page) => openThree(page, true), reload: true }
// The address already changes while the page waits to learn who is signed in.
const early: Journey = {
  ...opened,
  open: async (page) => {
    const finish = await hold(page, '/auth/session')
    for (const hash of ['#/queue', '#/collections', '#/queue']) await page.goto('/' + hash)
    finish()
    await shows(page, 'Analysis queue')
  },
}
const replaced: Journey = {
  open: async (page, server) => {
    await visit(page, '#/queue', 'Analysis queue')
    await visit(page, '#/characters?character=mochi', 'Mochi')
    server['/characters'].shift()
    await refocus(page, '/characters')
    await shows(page, 'Characters')
    await expect(page).toHaveURL('/#/characters')
    await page.getByRole('main').getByRole('link', { name: 'Bao' }).click()
    await shows(page, 'Bao')
  },
  titles: ['Bao', 'Characters'],
}

// Types into the form, which has three pages behind it and one ahead.
async function edit(page: Page, { open, reload }: Journey) {
  const server = await mockDashboard(page)
  server['/characters'].push(character('bao', { name: 'Bao' }))
  await open(page, server)
  await visit(page, form, 'Edit “Bao”', reload)
  await visit(page, '#/search', 'Search playground', reload)
  await page.goBack()
  await field(page).fill('Mine')
}

const back = (page: Page) => page.goBack()
const forward = (page: Page) => page.goForward()
const jump = (steps: number) => (page: Page) => page.evaluate((by) => window.history.go(by), steps)
async function backWhileItAsks(page: Page) {
  await back(page)
  await expect(question(page)).toBeVisible()
  await back(page)
}

for (const [name, journey] of Object.entries({
  'pages opened one after another': opened,
  'pages that were each reloaded': reloaded,
  'pages opened before the dashboard': early,
  'a page that gave up its address': replaced,
}))
  test(`staying keeps the whole history and its open entry after ${name}`, async ({ page }) => {
    await edit(page, journey)
    const { at, entries } = await trail(page)
    async function stay() {
      await answer(page, 'Keep editing')
      await expect.poll(() => trail(page)).toEqual({ at, entries })
      await expect(field(page)).toHaveValue('Mine')
    }
    for (const go of [back, back, back, backWhileItAsks, jump(-2), jump(-3), forward, back]) {
      await go(page)
      await stay()
    }

    // So every page around the form can still be reached.
    await forward(page)
    await answer(page, 'Discard changes')
    await shows(page, 'Search playground')
    await back(page)
    await field(page).fill('Mine')
    await back(page)
    await stay()
    await back(page)
    await answer(page, 'Discard changes')
    await shows(page, journey.titles[0])
    expect(await trail(page)).toEqual({ at: at - 1, entries })
    await back(page)
    await shows(page, journey.titles[1])
    expect(await trail(page)).toEqual({ at: at - 2, entries })
  })

test('after staying on a link, Back still leads to the page before the form', async ({ page }) => {
  await edit(page, opened)
  for (const name of ['Search', 'Library']) {
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name }).click()
    await answer(page, 'Keep editing')
    await expect(page).toHaveURL('/' + form)
    await expect(field(page)).toHaveValue('Mine')
  }
  await back(page)
  await answer(page, 'Discard changes')
  await shows(page, opened.titles[0])
  await back(page)
  await shows(page, opened.titles[1])
})
