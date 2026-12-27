import type { Page } from '@playwright/test'
import type { Sticker } from '../src/types/api'
import { fail, hold, mockDashboard, refocus } from './mock-api'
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
    // Every tag on screen, in order.
    shown: section.locator('span').filter({ has: page.getByRole('button') }),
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

// The API stores the next save at once, but its answer waits until the returned function runs.
async function delayAnswer(page: Page, cat: Sticker) {
  let answer = () => {}
  const waiting = new Promise<void>((resolve) => {
    answer = resolve
  })
  await page.route(
    api + '/stickers/tags',
    async (route) => {
      cat.manual_tags = route.request().postDataJSON().tags
      const json = { ...cat }
      await waiting
      return route.fulfill({ json })
    },
    { times: 1 },
  )
  return answer
}

const signedIn = { mode: 'telegram', account: { userId: '456', role: 'admin' } }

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

// You remove "ours" and add "mine". Another admin makes one of these edits too, then undoes it.
for (const when of ['before', 'after'])
  for (const { title, made, undone } of [
    {
      title: 'a tag you both removed and they restored stays',
      made: { stored: ['theirs'], seen: ['theirs', 'mine'] },
      undone: { stored: ['theirs', 'ours'], seen: ['theirs', 'ours', 'mine'] },
    },
    {
      title: 'a tag you both added and they removed stays away',
      made: { stored: ['ours', 'mine', 'theirs'], seen: ['mine', 'theirs'] },
      undone: { stored: ['ours', 'theirs'], seen: ['theirs'] },
    },
  ])
    test(`${title} when you save your other edit ${when} a refresh`, async ({ page }) => {
      const { cat, tag, shown, add, save, saved } = await openTags(page)
      await tag('ours').click()
      await add('mine')
      const refreshed = [made]
      if (when === 'after') refreshed.push(undone)
      for (const { stored, seen } of refreshed) {
        cat.manual_tags = stored
        await refocus(page, '/stickers/sync')
        await expect(shown).toHaveText(seen)
        await expect(save).toBeEnabled()
      }
      cat.manual_tags = undone.stored
      await save.click()
      await expect(saved).toBeVisible()
      expect(cat.manual_tags).toEqual(undone.seen)
      await expect(shown).toHaveText(undone.seen)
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
  await expect(save).toBeFocused()
  await expect(tag('ours')).toHaveAttribute('title', 'Saving…')
  await tag('ours').press('Enter')
  await expect(tag('ours')).toBeFocused()
  await save.focus()

  const refresh = await hold(page, '/stickers/sync')
  const refreshing = page.waitForRequest(api + '/stickers/sync')
  accept()
  await refreshing
  await expect(save).toHaveAttribute('aria-busy', 'true')
  await expect(save).toBeFocused()
  await add('next')
  await expect(plus).toHaveAttribute('title', 'Saving…')
  await plus.press('Enter')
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

// Another admin changes the tags after the API stored your save, and refreshes show that before the
// answer to the save arrives. The removal leaves the list as it was before your save.
for (const { change, lists, refresh } of [
  { change: 'a newer tag', lists: [['ours', 'mine', 'theirs']], refresh: 'works' },
  { change: 'a newer tag', lists: [['ours', 'mine', 'theirs']], refresh: 'fails' },
  { change: 'a newer removal', lists: [['ours', 'mine', 'theirs'], ['ours']], refresh: 'fails' },
])
  test(`a late answer to a save keeps ${change} when the refresh after it ${refresh}`, async ({
    page,
  }) => {
    const { cat, shown, add, save, saved } = await openTags(page)
    const answer = await delayAnswer(page, cat)
    await add('mine')
    await save.click()
    await expect.poll(() => cat.manual_tags).toEqual(['ours', 'mine'])
    for (const tags of lists) {
      cat.manual_tags = tags
      await refocus(page, '/stickers/sync')
      await expect(shown).toHaveText(tags)
    }

    const latest = cat.manual_tags
    let outage
    if (refresh === 'fails') outage = await fail(page, '/stickers/sync')
    answer()
    await expect(saved).toBeVisible()
    await expect(shown).toHaveText(latest)

    await outage?.dispose()
    await add('next')
    await save.click()
    await expect(saved).toBeVisible()
    expect(cat.manual_tags).toEqual([...latest, 'next'])
  })

// No refresh ever showed your edits, because each was undone before the next one.
test('edits that the API accepted are not sent again after another admin undid them', async ({
  page,
}) => {
  const { cat, tag, shown, add, save, saved } = await openTags(page)
  cat.manual_tags = ['ours', 'old']
  await refocus(page, '/stickers/sync')
  await expect(shown).toHaveText(['ours', 'old'])
  const answer = await delayAnswer(page, cat)
  await tag('old').click()
  await add('mine')
  await save.click()
  await expect.poll(() => cat.manual_tags).toEqual(['ours', 'mine'])
  const undone = ['ours', 'old', 'theirs']
  cat.manual_tags = undone
  await refocus(page, '/stickers/sync')
  await expect(tag('theirs')).toBeVisible()
  answer()
  await expect(saved).toBeVisible()
  await expect(shown).toHaveText(undone)

  await add('next')
  await save.click()
  await expect(saved).toBeVisible()
  expect(cat.manual_tags).toEqual([...undone, 'next'])
})
