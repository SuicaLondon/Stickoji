import type { Locator, Page } from '@playwright/test'
import { sticker } from '../src/testing/fixtures'
import { api, expect, test } from './test'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

async function noHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(0)
}

test('every page fits a phone viewport', async ({ page }) => {
  for (const route of [
    'library',
    'import',
    'collections',
    'characters',
    'queue',
    'search',
    'usage',
  ]) {
    await page.goto(`/#/${route}`)
    await expect(page.getByRole('main')).toBeVisible()
    await noHorizontalOverflow(page)
  }
})

test('the inspector opens as a drawer and closes', async ({ page }) => {
  await page.goto('/#/library')
  await page.getByRole('button', { name: /ごろごろ/ }).click()
  const inspector = page.getByRole('complementary')
  await expect(inspector).toBeVisible()
  await expect(inspector.getByText('Original lettering').first()).toBeVisible()
  // The drawer takes focus, hides the grid from keyboard focus and closes on Escape.
  await expect(inspector).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(page.getByRole('button', { name: 'Import stickers' })).not.toBeFocused()
  // Nothing under the drawer can take focus: it stays in the drawer or leaves the page.
  expect(
    await page.evaluate(() => {
      const active = document.activeElement
      return active === null || active === document.body || active.closest('aside') !== null
    }),
  ).toBe(true)
  await inspector.focus()
  await page.keyboard.press('Escape')
  await expect(inspector).toBeHidden()
  await expect(page.getByRole('button', { name: /ごろごろ/ })).toBeFocused()
  await page.getByRole('button', { name: /ごろごろ/ }).click()
  await inspector.getByRole('button', { name: 'Close' }).click()
  await expect(inspector).toBeHidden()
})

// The middle of what a locator shows, to click there whatever lies on top of it.
async function centerOf(locator: Locator) {
  const box = (await locator.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

test('the language picker lines up with phone actions and desktop menu items', async ({ page }) => {
  await page.route(api + '/auth/session', (route) =>
    route.fulfill({ json: { mode: 'telegram', account: { userId: '123', role: 'owner' } } }),
  )
  await page.route(api + '/stickers', (route) =>
    route.fulfill({ json: [sticker('motion', { format: 'webm', moving: true })] }),
  )
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/#/collections')
  const picker = page.getByRole('combobox', { name: 'Interface language' })
  const playback = page.getByRole('button', { name: /^(Play|Pause) previews$/ })
  const logout = page.getByRole('button', { name: 'Sign out' })
  await expect(playback).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const row = (await centerOf(picker)).y
  expect((await centerOf(page.getByRole('link', { name: 'Stickoji', exact: true }))).y).toBe(row)
  expect((await centerOf(playback)).y).toBe(row)
  expect((await centerOf(logout)).y).toBe(row)
  await noHorizontalOverflow(page)

  await page.setViewportSize({ width: 1280, height: 800 })
  const item = page.getByRole('navigation').getByRole('link').first()
  const { x, width, height } = (await item.boundingBox())!
  expect(await picker.boundingBox()).toMatchObject({ x, width, height })
})

test('a click on the page dimmed beside the drawer closes it', async ({ page }) => {
  // On a tablet the drawer leaves the page in view beside it, the navigation spine included.
  await page.setViewportSize({ width: 1024, height: 768 })
  await page.goto('/#/library')
  const tile = page.getByRole('button', { name: /ごろごろ/ })
  const inspector = page.getByRole('complementary')
  const importLink = await centerOf(
    page.getByRole('navigation').getByRole('link', { name: 'Import' }),
  )
  await tile.click()
  await expect(inspector).toBeFocused()
  // A click on the dimmed page closes the drawer, and the tile that opened it takes focus again.
  const drawer = (await inspector.boundingBox())!
  await page.mouse.click(drawer.x / 2, drawer.y + drawer.height / 2)
  await expect(inspector).toBeHidden()
  await expect(tile).toBeFocused()
  // A link under the dimmed page does not follow the click: the drawer closes, the page stays.
  await tile.click()
  await expect(inspector).toBeVisible()
  await page.mouse.click(importLink.x, importLink.y)
  await expect(inspector).toBeHidden()
  await expect(page).toHaveURL(/#\/library$/)

  // From 80rem the inspector sits beside the grid and nothing dims, so a click beside it does
  // not close it. Closing would have changed the address before the click returned.
  await page.setViewportSize({ width: 1280, height: 720 })
  await tile.click()
  await expect(inspector).toBeVisible()
  const title = await centerOf(page.getByRole('heading', { name: 'Sticker library', level: 1 }))
  await page.mouse.click(title.x, title.y)
  expect(await page.evaluate(() => window.location.hash)).toMatch(/sticker=/)
  await expect(inspector).toBeVisible()
})

test('search panels stack on a phone', async ({ page }) => {
  await page.goto('/#/search')
  await page.getByRole('button', { name: 'Daily replies', exact: true }).click()
  await page.getByPlaceholder('Search query, in any language').fill('penguin')
  await page.getByRole('button', { name: 'Compare all four' }).click()
  const text = page.getByRole('region', { name: 'Lettering', exact: true })
  const description = page.getByRole('region', { name: 'Description', exact: true })
  await expect(description.getByRole('button', { name: /謝謝你/ })).toBeVisible()
  const a = await text.boundingBox()
  const b = await description.boundingBox()
  expect(b!.y).toBeGreaterThan(a!.y + a!.height - 1)
  await noHorizontalOverflow(page)
})

test('a missing sticker link leaves mobile navigation usable', async ({ page }) => {
  await page.goto('/#/library?sticker=missing')
  await expect(page).toHaveURL(/#\/library$/)
  await expect(page.getByRole('complementary')).toHaveCount(0)
  await page.getByRole('navigation').getByRole('link', { name: 'Import' }).click()
  await expect(page).toHaveURL(/#\/import$/)
})

test('the sticker picker fills a phone screen', async ({ page }) => {
  await page.goto('/#/collections')
  await page.getByRole('link', { name: /Picks/ }).click()
  await page.getByRole('button', { name: 'Add stickers' }).click()
  const picker = page.getByRole('dialog', { name: 'Add stickers to “Picks”' })
  await expect(picker).toBeVisible()
  expect(await picker.boundingBox()).toEqual({ x: 0, y: 0, width: 390, height: 844 })
  await expect(picker.getByRole('status')).toHaveText(/in this collection$/)
  // Only the list scrolls: the title and Done stay on screen as the sets open.
  for (const group of await picker.getByRole('group').all())
    await group.getByRole('button', { name: /^Choose stickers/ }).click()
  await expect(picker.getByRole('heading', { name: 'Add stickers to “Picks”' })).toBeInViewport()
  const done = picker.getByRole('button', { name: 'Done' })
  await expect(done).toBeInViewport()
  expect(await picker.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(
    0,
  )
  await noHorizontalOverflow(page)
  await done.click()
  await expect(picker).toBeHidden()
})
