import type { Page } from '@playwright/test'
import { mockDashboard, refocus } from './mock-api'
import { api, expect, test } from './test'

// Opens a sticker tagged "ours". Changing `cat` acts as another admin, and a save replaces its
// whole list, as in the API.
async function openTags(page: Page, session?: unknown) {
  const server = await mockDashboard(page)
  if (session) server['/auth/session'] = session
  const [cat] = server['/stickers']
  await page.route(api + '/stickers/tags', (route) => {
    cat.manual_tags = route.request().postDataJSON().tags
    return route.fulfill({ json: cat })
  })
  await page.goto('/#/library?sticker=cat')
  const section = page
    .getByRole('complementary')
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Manual tags' }) })
  const input = section.getByLabel('Add a tag')
  const tag = (name: string) => section.getByRole('button', { name: 'Remove tag ' + name })
  await expect(tag('ours')).toBeVisible()
  // The page is still loading. A test's own refresh must not join one of those reads.
  await refocus(page, '/stickers/sync')
  return {
    cat,
    input,
    tag,
    async add(name: string) {
      await input.fill(name)
      await input.press('Enter')
    },
    plus: section.getByRole('button', { name: 'Add tag' }),
    save: section.getByRole('button', { name: 'Save tags' }),
    saved: section.getByText('Tags saved'),
    error: section.getByRole('alert'),
  }
}

const signedIn = { mode: 'telegram', account: { userId: '456', role: 'admin' } }

const fail = (page: Page, path: string) =>
  page.route(api + path, (route) => route.fulfill({ status: 503, json: { error: 'Down.' } }))

// Answers to this path wait until the returned function runs.
async function hold(page: Page, path: string) {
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

test('tags changed elsewhere appear after a refresh and leave nothing to save', async ({
  page,
}) => {
  const { cat, tag, save } = await openTags(page)
  cat.manual_tags = ['ours', 'theirs']
  await refocus(page, '/stickers/sync')
  await expect(tag('theirs')).toBeVisible()
  await expect(save).toBeDisabled()

  cat.manual_tags = ['theirs']
  await refocus(page, '/stickers/sync')
  await expect(tag('ours')).toBeHidden()
  await expect(tag('theirs')).toBeVisible()
  await expect(save).toBeDisabled()
})

for (const when of ['before', 'after']) {
  test(`adding a tag and saving ${when} a refresh keeps what changed elsewhere`, async ({
    page,
  }) => {
    const { cat, tag, add, save, saved } = await openTags(page)
    await add('mine')
    cat.manual_tags = ['theirs']
    if (when === 'after') {
      await refocus(page, '/stickers/sync')
      await expect(tag('theirs')).toBeVisible()
      await expect(tag('mine')).toBeVisible()
    }
    await save.click()
    await expect(saved).toBeVisible()
    expect(cat.manual_tags).toEqual(['theirs', 'mine'])
    await expect(tag('theirs')).toBeVisible()
    await expect(tag('mine')).toBeVisible()
    await expect(tag('ours')).toBeHidden()
    await expect(save).toBeDisabled()
  })

  test(`removing a tag and saving ${when} a refresh keeps one added elsewhere`, async ({
    page,
  }) => {
    const { cat, tag, save, saved } = await openTags(page)
    await tag('ours').click()
    cat.manual_tags = ['ours', 'theirs']
    if (when === 'after') {
      await refocus(page, '/stickers/sync')
      await expect(tag('theirs')).toBeVisible()
      await expect(tag('ours')).toBeHidden()
    }
    await save.click()
    await expect(saved).toBeVisible()
    expect(cat.manual_tags).toEqual(['theirs'])
    await expect(tag('theirs')).toBeVisible()
  })
}

test('a save does not rely on a refresh that began before it', async ({ page }) => {
  const { cat, add, save, saved } = await openTags(page)
  await page.route(api + '/stickers/sync', () => {}, { times: 1 })
  const refreshing = page.waitForRequest(api + '/stickers/sync')
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
  await refreshing
  await add('mine')
  cat.manual_tags = ['ours', 'theirs']
  await save.click()
  await expect(saved).toBeVisible()
  expect(cat.manual_tags).toEqual(['ours', 'theirs', 'mine'])
})

test('a failed read before the save overwrites nothing and keeps your edits', async ({ page }) => {
  const { cat, tag, add, save, saved, error } = await openTags(page)
  await add('mine')
  cat.manual_tags = ['ours', 'theirs']
  const outage = await fail(page, '/stickers/sync')
  await save.click()
  await expect(error).toBeVisible()
  expect(cat.manual_tags).toEqual(['ours', 'theirs'])
  await expect(tag('mine')).toBeVisible()

  await outage.dispose()
  await save.click()
  await expect(saved).toBeVisible()
  await expect(error).toBeHidden()
  expect(cat.manual_tags).toEqual(['ours', 'theirs', 'mine'])
})

test('a denied read before the save overwrites nothing and keeps your edits', async ({ page }) => {
  const { cat, tag, add, save, error } = await openTags(page, signedIn)
  await add('mine')
  cat.manual_tags = ['ours', 'theirs']
  await page.route(
    api + '/stickers/sync',
    (route) => route.fulfill({ status: 403, json: { error: 'Denied.' } }),
    { times: 1 },
  )
  await save.click()
  await expect(error).toBeVisible()
  expect(cat.manual_tags).toEqual(['ours', 'theirs'])
  await expect(tag('mine')).toBeVisible()
  await expect(save).toBeEnabled()
})

test('a save completes while another tab makes this one check its session', async ({ page }) => {
  const { cat, tag, add, save, saved } = await openTags(page, signedIn)
  await add('mine')
  cat.manual_tags = ['ours', 'theirs']
  const read = await hold(page, '/stickers/sync')
  const reading = page.waitForRequest(api + '/stickers/sync')
  await save.click()
  await reading
  const check = await hold(page, '/auth/session')
  await page.evaluate(() => new BroadcastChannel('stickoji:session').postMessage('check'))
  await expect(save).toBeHidden()
  read()
  await expect.poll(() => cat.manual_tags).toEqual(['ours', 'theirs', 'mine'])
  check()
  await expect(saved).toBeVisible()
  await expect(tag('theirs')).toBeVisible()
  await expect(save).toBeDisabled()

  cat.manual_tags = ['ours', 'theirs']
  await refocus(page, '/stickers/sync')
  await expect(tag('mine')).toBeHidden()
  await expect(save).toBeDisabled()
})

test('a refused save overwrites nothing and keeps your edits', async ({ page }) => {
  const { cat, tag, add, save, error } = await openTags(page)
  await add('mine')
  await tag('ours').click()
  cat.manual_tags = ['ours', 'theirs']
  await fail(page, '/stickers/tags')
  await save.click()
  await expect(error).toBeVisible()
  expect(cat.manual_tags).toEqual(['ours', 'theirs'])
  await expect(tag('theirs')).toBeVisible()
  await expect(tag('mine')).toBeVisible()
  await expect(tag('ours')).toBeHidden()
  await expect(save).toBeEnabled()
})

test('a tag you saved goes away once another admin removes it', async ({ page }) => {
  const { cat, tag, add, save, saved } = await openTags(page)
  await add('mine')
  await save.click()
  await expect(saved).toBeVisible()
  cat.manual_tags = ['ours']
  await refocus(page, '/stickers/sync')
  await expect(tag('mine')).toBeHidden()
  await expect(save).toBeDisabled()
})

test('an edit someone else made too does not undo their next change', async ({ page }) => {
  const { cat, tag, save } = await openTags(page)
  await tag('ours').click()
  cat.manual_tags = []
  await refocus(page, '/stickers/sync')
  await expect(save).toBeDisabled()
  cat.manual_tags = ['ours']
  await refocus(page, '/stickers/sync')
  await expect(tag('ours')).toBeVisible()
  await expect(save).toBeDisabled()
})

test('during a save, tags wait, focus stays on its button and typed text is kept', async ({
  page,
}) => {
  const { cat, input, tag, add, plus, save, saved } = await openTags(page)
  await add('mine')
  const accept = await hold(page, '/stickers/tags')
  const posted = page.waitForRequest(api + '/stickers/tags')
  await save.press('Enter')
  await posted
  await expect(tag('ours')).toBeDisabled()

  const refresh = await hold(page, '/stickers/sync')
  const refreshing = page.waitForRequest(api + '/stickers/sync')
  accept()
  await refreshing
  await expect(save).toHaveAttribute('aria-busy', 'true')
  await expect(save).toBeFocused()
  await add('next')
  await expect(plus).toBeDisabled()
  await expect(input).toHaveValue('next')
  refresh()
  await expect(saved).toBeVisible()
  expect(cat.manual_tags).toEqual(['ours', 'mine'])
  await expect(input).toHaveValue('next')
  await input.press('Enter')
  await expect(tag('next')).toBeVisible()
  await expect(save).toBeEnabled()
})

test('saved tags stay on screen when the refresh after the save fails', async ({ page }) => {
  const { cat, tag, add, save, saved } = await openTags(page)
  await add('mine')
  cat.manual_tags = ['ours', 'theirs']
  const accept = await hold(page, '/stickers/tags')
  const posted = page.waitForRequest(api + '/stickers/tags')
  await save.click()
  await posted
  await fail(page, '/stickers/sync')
  accept()
  await expect(saved).toBeVisible()
  await expect(tag('theirs')).toBeVisible()
  await expect(tag('mine')).toBeVisible()
  await expect(save).toBeDisabled()
})
