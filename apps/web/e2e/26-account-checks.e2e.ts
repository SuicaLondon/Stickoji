import type { Locator, Page } from '@playwright/test'
import { analysis, binding, character, job, sticker } from '../src/testing/fixtures'
import type { PostResponse } from '../src/types/api'
import { fail, hold, mockDashboard, refocus } from './mock-api'
import { api, expect, test } from './test'

const signedInAs = (userId: string) => ({ mode: 'telegram', account: { userId, role: 'owner' } })
const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: true })

async function dashboard(page: Page) {
  const server = await mockDashboard(page)
  server['/auth/session'] = signedInAs('456')
  return server
}

// Another tab makes this one check the account, which hides the page. Meanwhile the API answers
// the request that `send` starts.
async function answerDuringCheck(
  page: Page,
  path: string,
  send: () => Promise<void>,
  meanwhile: () => Promise<unknown> = async () => {},
) {
  const navigation = page.getByRole('navigation', { name: 'Main' })
  const answer = await hold(page, path)
  const sent = page.waitForRequest(api + path)
  await send()
  const request = await sent
  const finish = await hold(page, '/auth/session')
  await page.evaluate(() => new BroadcastChannel('stickoji:session').postMessage('check'))
  await expect(navigation).toBeHidden()
  await meanwhile()
  answer()
  await (await request.response())!.finished()
  // The hidden page takes a moment to notice.
  await page.waitForTimeout(300)
  finish()
  await expect(navigation).toBeVisible()
}

const reply = (page: Page, path: string, json: unknown) =>
  page.route(api + path, (route) => route.fulfill({ json }))

const panel: PostResponse<'/search'>['panels'][number] = {
  mode: 'agent',
  actualMode: 'agent',
  status: 'ok',
  message: null,
  results: [{ id: 'cat', text: '', description: 'A cat waves.', score: 0.9 }],
  elapsedMs: 5,
  providerCalls: 3,
  inputTokens: 100,
  outputTokens: 20,
  costMicros: 900,
  toolLimit: 6,
  tools: [],
}
const proposal: PostResponse<'/stickers/reviews'>[number] = {
  stickerId: 'cat',
  baseRevisionId: 'r1',
  reviewId: 'p1',
  createdAt: '2026-12-02T00:00:00Z',
  model: 'simulated',
  promptVersion: '1',
  candidate: analysis({ description: 'A yellow cat waves.' }),
  decision: null,
  resultRevisionId: null,
}

// Each opens the page with a mocked API and returns the button that sends the request to `path`.
// Once the API has answered, the page shows `done`.
type Action = {
  path: string
  open: (page: Page) => Promise<Locator>
  done: (page: Page) => Locator
}
const actions: Record<string, Action> = {
  'the answer to a paid search': {
    path: '/search',
    async open(page) {
      // The chosen collection's members, unlike the list of every collection's.
      await page.route(api + '/scope', (route) => {
        if (!route.request().postDataJSON()?.collections) return route.fallback()
        return route.fulfill({ json: { stickerIds: ['cat'] } })
      })
      await reply(page, '/search', { panels: [panel] })
      await page.goto('/#/search?in=daily')
      await page.getByPlaceholder('Search query, in any language').fill('a cat')
      return button(page, 'Run Agent')
    },
    done: (page) => page.getByRole('region', { name: 'Agent', exact: true }).getByRole('listitem'),
  },
  'a paid analysis': {
    path: '/analysis/confirm',
    async open(page) {
      await reply(page, '/analysis/preview', { stickerIds: ['dog'], estimatedMicros: 100 })
      await reply(page, '/analysis/confirm', { stickerIds: ['dog'], queued: 1 })
      await page.goto('/#/library?sticker=dog')
      await button(page, /^Start analysis/).click()
      return page.getByRole('dialog').getByRole('button', { name: 'Queue analysis' })
    },
    done: (page) => page.getByText('Analysis queued.'),
  },
  'the receipt of an import': {
    path: '/imports/telegram/confirm',
    async open(page) {
      await reply(page, '/imports/telegram/preview', {
        id: '00000000-0000-4000-8000-000000000001',
        name: 'Garden',
        stickerCount: 1,
        samples: [],
        alreadyImported: false,
        analysisEnabled: true,
      })
      const receipt = { setId: 'cats', stickerIds: ['cat'], queued: 0 }
      await reply(page, '/imports/telegram/confirm', receipt)
      await page.goto('/#/import')
      await page.getByLabel('Share link').fill('https://t.me/addstickers/garden')
      await button(page, 'Preview set').click()
      return button(page, 'Import 1 sticker')
    },
    done: (page) => page.getByRole('region', { name: 'Imported “Garden”' }),
  },
  'a published decision': {
    path: '/stickers/reviews/decide',
    async open(page) {
      const waiting = [proposal]
      await page.route(api + '/stickers/reviews', (route) => route.fulfill({ json: waiting }))
      await page.route(api + '/stickers/reviews/decide', (route) => {
        waiting.pop()
        const json = job('j1', { sticker_id: 'cat', stage: 'embedding' })
        return route.fulfill({ json })
      })
      await page.goto('/#/library?sticker=cat&analysis=review')
      return button(page, 'Publish proposal')
    },
    done: (page) => page.getByText('Decision saved'),
  },
  'stickers taken from a character': {
    path: '/characters/stickers',
    async open(page) {
      const linked = ['cat', 'dog'].map((id) => binding('mochi', id, { inferred: true }))
      await page.route(api + '/characters/bindings', (route) => route.fulfill({ json: linked }))
      await page.route(api + '/characters/stickers', (route) => {
        linked[0] = binding('mochi', 'cat', { inferred: true, manual: 'exclude' })
        return route.fulfill({ json: { ok: true } })
      })
      await page.goto('/#/characters?character=mochi')
      await button(page, 'Remove from stickers…').click()
      const dialog = page.getByRole('dialog')
      await dialog.getByRole('listitem').first().click()
      return dialog.getByRole('button', { name: 'Remove from 1 sticker' })
    },
    done: (page) => page.getByText('Removed from 1 sticker.'),
  },
}
for (const [name, { path, open, done }] of Object.entries(actions))
  test(`${name} shows up even if it lands during a check of the account`, async ({ page }) => {
    const server = await dashboard(page)
    server['/stickers'][1] = sticker('dog')
    const press = await open(page)
    await answerDuringCheck(page, path, () => press.click())
    await expect(done(page)).toBeVisible()
  })

test('Back during a check of the account counts more than the way out of a deleted character', async ({
  page,
}) => {
  const server = await dashboard(page)
  server['/characters'] = [character('mochi', { name: 'Mochi' })]
  await page.goto('/#/queue')
  await page.goto('/#/characters?character=mochi&edit=profile')
  await button(page, 'Delete character…').click()
  const confirm = page.getByRole('dialog').getByRole('button', { name: 'Delete character' })
  await answerDuringCheck(
    page,
    '/characters/delete',
    () => confirm.click(),
    () => page.goBack(),
  )
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Analysis queue')
  await expect(page).toHaveURL('/#/queue')
})

test('a budget saved during a check of the account never undoes a later one', async ({ page }) => {
  const server = await dashboard(page)
  const settings = Object.assign(server['/settings'], { budget: 20_000_000 })
  const saves: unknown[] = []
  await page.route(api + '/settings', (route) => {
    if (route.request().method() === 'GET') return route.fallback()
    const changes = route.request().postDataJSON()
    saves.push(changes)
    return route.fulfill({ json: Object.assign(settings, changes) })
  })
  await page.goto('/#/usage')
  const budget = page.getByLabel('Monthly AI budget (USD)')
  const save = button(page, 'Save')
  await budget.fill('50')
  await answerDuringCheck(page, '/settings', () => save.click())
  await expect(budget).toHaveValue('50')

  // Another owner lowers it while this page stays open.
  settings.budget = 5_000_000
  await refocus(page, '/settings')
  await expect(budget).toHaveValue('5')
  await page.getByLabel('Daily private AI turns per user').fill('30')
  await save.click()
  await expect.poll(() => saves).toEqual([{ budget: 50_000_000 }, { dailySearchLimit: 30 }])
})

// Types a note, then checks the account while its API does not answer, for an hour.
async function failCheck(page: Page) {
  await page.clock.install()
  await page.goto('/#/collections?collection=daily')
  await button(page, 'Analysis context').click()
  const note = page.getByRole('dialog', { name: 'Analysis context' }).getByRole('textbox')
  await note.fill('Mine')
  const outage = await fail(page, '/auth/session')
  await refocus(page, '/auth/session')
  const retry = button(page, 'Retry')
  await expect(retry).toBeVisible()
  // Not on the language list, which the rest of the note would change.
  await expect(retry).toBeFocused()
  await expect(note).toBeHidden()
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden()
  // Chromium closes a dialog that prevents this more than once or twice.
  for (let press = 0; press < 4; press += 1) await page.keyboard.press('Escape')
  await page.clock.fastForward('01:00:00')
  await outage.dispose()
  return { note, retry }
}

for (const mode of ['local', 'telegram'])
  test(`unsaved text stays when a check of the ${mode} account fails`, async ({ page }) => {
    const server = await dashboard(page)
    if (mode === 'local') server['/auth/session'] = { mode, account: null }
    const { note, retry } = await failCheck(page)
    await retry.click()
    await expect(note).toBeVisible()
    await expect(note).toHaveValue('Mine')
    await expect(retry).toBeHidden()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: 'Discard your changes?' })).toBeVisible()
  })

test('one press of Retry gets past an API that fails once more', async ({ page }) => {
  await dashboard(page)
  const { note, retry } = await failCheck(page)
  await page.route(api + '/auth/session', (route) => route.fulfill({ status: 503 }), { times: 1 })
  await retry.click()
  await expect(note).toHaveValue('Mine')
  await expect(retry).toBeHidden()
})

// The import form shows nothing from the API, so its text goes only if the whole page starts over.
test('another account after a failed check sees nothing of the last one', async ({ page }) => {
  const server = await dashboard(page)
  await page.goto('/#/import')
  const link = page.getByLabel('Share link')
  await link.fill('https://t.me/addstickers/mine')
  await expect(page.getByRole('link', { name: 'Library 2' })).toBeVisible()
  const outage = await fail(page, '/auth/session')
  await refocus(page, '/auth/session')
  const retry = button(page, 'Retry')
  await expect(retry).toBeVisible()
  await outage.dispose()
  server['/auth/session'] = signedInAs('789')
  await hold(page, '/stickers/sync')
  await retry.click()
  // No count until the API has answered this account.
  await expect(page.getByRole('link', { name: 'Library', exact: true })).toBeVisible()
  await expect(link).toHaveValue('')
})

// Saves a character started from a sticker. The API accepts it, but the given refresh, which comes
// before the link to that sticker, waits until the returned function runs. `linkedBy` lists the
// accounts that linked it.
async function saveFromSticker(page: Page, refreshed: string) {
  const server = await dashboard(page)
  await page.goto('/#/characters?character=new&sticker=dog')
  const name = page.getByRole('textbox', { name: 'Name' })
  await name.fill('Bao')
  await refocus(page, '/characters')
  const refresh = await hold(page, refreshed)
  await page.route(api + '/characters', (route) => {
    if (route.request().method() === 'GET') return route.fallback()
    const bao = character('bao', route.request().postDataJSON())
    server['/characters'].push(bao)
    return route.fulfill({ json: bao })
  })
  const linkedBy: string[] = []
  await page.route(api + '/characters/stickers', (route) => {
    const { userId } = (server['/auth/session'] as ReturnType<typeof signedInAs>).account
    // The API refuses a change that names another account than its session has.
    const shown = route.request().headers()['x-dashboard-account']
    if (shown && shown !== userId)
      return route.fulfill({ status: 403, json: { error: 'Signed in with another account.' } })
    linkedBy.push(userId)
    return route.fulfill({ json: { ok: true } })
  })
  const refreshing = page.waitForRequest(
    (request) => request.url() === api + refreshed && request.method() === 'GET',
  )
  await button(page, 'Save character').click()
  await refreshing
  return { server, name, refresh, linkedBy }
}

// What another tab of the dashboard sends.
const tell = (page: Page, message: 'check' | 'logout') =>
  page.evaluate((text) => new BroadcastChannel('stickoji:session').postMessage(text), message)

// The check hides the page, which cancels one of these refreshes at once. The other one waits for
// the account.
for (const refreshed of ['/characters', '/characters/bindings']) {
  test(`another account does not link a character saved before it signed in: ${refreshed}`, async ({
    page,
  }) => {
    const { server, name, refresh, linkedBy } = await saveFromSticker(page, refreshed)
    server['/auth/session'] = signedInAs('789')
    const reloaded = page.waitForRequest(api + '/stickers/sync')
    await tell(page, 'check')
    await reloaded
    refresh()
    // The address stays, and the form there starts over.
    await expect(name).toHaveValue('')
    expect(linkedBy).toEqual([])
  })

  test(`a character is still linked after a check finds the same account: ${refreshed}`, async ({
    page,
  }) => {
    const { refresh, linkedBy } = await saveFromSticker(page, refreshed)
    const checked = page.waitForResponse(api + '/auth/session')
    await tell(page, 'check')
    await checked
    refresh()
    await expect(page).toHaveURL('/#/library?sticker=dog')
    expect(linkedBy).toEqual(['456'])
  })
}

test('a character saved before its session ended is not linked by the next one', async ({
  page,
}) => {
  const { server, linkedBy } = await saveFromSticker(page, '/characters')
  server['/auth/session'] = signedInAs('789')
  await tell(page, 'logout')
  await expect(page.getByRole('link', { name: 'Sign in with Telegram' })).toBeVisible()
  await page.waitForTimeout(300)
  expect(linkedBy).toEqual([])
})

// Saving a reference reads the character first, and the account can change before that is answered.
async function openReference(page: Page) {
  const server = await dashboard(page)
  await reply(page, '/characters/bindings', [binding('mochi', 'cat', { manual: 'include' })])
  const saved: unknown[] = []
  await page.route(api + '/characters/update', (route) => {
    saved.push(route.request().postDataJSON())
    return route.fulfill({ json: { ok: true } })
  })
  await page.goto('/#/library?sticker=cat')
  const more = button(page, 'More for Mochi')
  await more.click()
  await refocus(page, '/characters')
  async function add() {
    const reading = page.waitForRequest(api + '/characters')
    await button(page, 'Add as reference').click()
    await reading
  }
  // The page of the other account loads its own stickers.
  const replaced = () => page.waitForRequest(api + '/stickers/sync')
  async function expectNothingSaved() {
    await expect(more).toBeVisible()
    await page.waitForTimeout(300)
    expect(saved).toEqual([])
  }
  return { server, add, replaced, expectNothingSaved }
}

test('a reference another account was adding is not saved', async ({ page }) => {
  const { server, add, replaced, expectNothingSaved } = await openReference(page)
  const read = await hold(page, '/characters')
  await add()
  server['/auth/session'] = signedInAs('789')
  const next = replaced()
  await tell(page, 'check')
  await next
  read()
  await expectNothingSaved()
})

// The page stays for a moment after the check has found the other account.
test('a reference added while another account takes over the page is not saved', async ({
  page,
}) => {
  await page.clock.install({ time: '2026-12-01T00:00:00Z' })
  const { server, add, replaced, expectNothingSaved } = await openReference(page)
  // The API would refuse these to the old page, and that hides it.
  const syncs = await Promise.all(['/stickers/sync', '/jobs/sync'].map((path) => hold(page, path)))
  server['/auth/session'] = signedInAs('789')
  await page.clock.pauseAt('2026-12-01T00:10:00Z')
  const checked = page.waitForResponse(api + '/auth/session')
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
  await (await checked).finished()
  const read = await hold(page, '/characters')
  await add()
  const next = replaced()
  await page.clock.resume()
  await next
  read()
  for (const release of syncs) release()
  await expectNothingSaved()
})
