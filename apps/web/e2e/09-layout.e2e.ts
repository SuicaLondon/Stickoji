import type { Locator, Page } from '@playwright/test'
import { expect, test } from './test'

// Runs last, so every page holds the catalog that the earlier specs built.
const phone = { width: 390, height: 844 }
const desktop = { width: 1280, height: 720 }
const pages = ['library', 'import', 'collections', 'characters', 'queue', 'search', 'usage']

async function openCollection(page: Page, name: string) {
  await page.goto('/#/collections')
  await page.getByRole('link', { name: new RegExp(`^${name}`) }).click()
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()
  await expect(page.getByRole('main').getByRole('group').first()).toBeVisible()
}

async function boxes(locators: Locator[]) {
  const all = await Promise.all(locators.map((locator) => locator.boundingBox()))
  return all.map((box) => box!)
}

// The controls of one row are equally tall and sit on one center line.
async function expectRow(locators: Locator[]) {
  const row = await boxes(locators)
  const centers = row.map((box) => box.y + box.height / 2)
  expect(new Set(row.map((box) => Math.round(box.height))).size).toBe(1)
  expect(Math.max(...centers) - Math.min(...centers)).toBeLessThanOrEqual(1)
}

// The same control in several rows forms one column.
async function expectColumn(locators: Locator[]) {
  const column = await boxes(locators)
  expect(new Set(column.map((box) => Math.round(box.x))).size).toBe(1)
  expect(new Set(column.map((box) => Math.round(box.width))).size).toBe(1)
}

test('the controls of every level line up', async ({ page }) => {
  await page.setViewportSize(desktop)
  await openCollection(page, 'Telegram picks')
  const button = (name: string | RegExp) => page.getByRole('main').getByRole('button', { name })
  await expectRow([
    button('Start analysis Telegram picks'),
    button('Analysis context'),
    button('Add stickers'),
  ])
  await expectRow([
    button('Start analysis Garden Friends'),
    button('Unfollow Garden Friends'),
    button('Hide stickers Garden Friends'),
  ])
  await expectColumn([button('Unfollow Garden Friends'), button('Unfollow Cleared Pals')])
  await expectColumn([button('Hide stickers Garden Friends'), button('Hide stickers Cleared Pals')])

  // In the picker, the sets to add and the ones already followed share their columns.
  await button('Add stickers').click()
  const picker = page.getByRole('dialog', { name: 'Add stickers to “Telegram picks”' })
  await expect(picker.getByRole('group').first()).toBeVisible()
  await expectRow([
    picker.getByRole('button', { name: 'Add set Motion' }),
    picker.getByRole('button', { name: 'Choose stickers Motion' }),
  ])
  await expectColumn(await picker.getByRole('button', { name: /^Add set/ }).all())
  await expectColumn(await picker.getByRole('button', { name: /^Choose stickers/ }).all())
  await picker.getByRole('button', { name: 'Done' }).click()

  await page.goto('/#/library')
  const library = page.getByRole('region', { name: 'Telegram picks' })
  await expectRow([
    library.getByRole('link', { name: 'Edit Telegram picks' }),
    library.getByRole('button', { name: 'Start analysis Telegram picks' }),
  ])
  await expectColumn(await library.getByRole('button', { name: /^Start analysis/ }).all())
})

test('the library loads artwork as it enters view without fetching every history', async ({
  page,
}) => {
  await page.setViewportSize(phone)
  const histories: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/stickers/history')) histories.push(request.url())
  })
  await page.goto('/#/library')
  // The slots stay in place while buttons mount and unmount around the viewport.
  const tiles = page.locator('[data-sticker-slot]')
  const media = (tile: Locator) => tile.locator('.sticker-float').locator('img,video,canvas,svg')
  await tiles.first().scrollIntoViewIfNeeded()
  await expect(media(tiles.first()).first()).toBeVisible()
  const last = tiles.last()
  await expect(last).not.toBeInViewport()
  const art = media(last)
  await expect(art).toHaveCount(0)
  await last.scrollIntoViewIfNeeded()
  await expect(art.first()).toBeVisible()
  const button = last.getByRole('button')
  await button.focus()
  await expect(button).toBeFocused()
  expect(histories).toEqual([])
})

test('artwork of any shape stays inside a square slot', async ({ page }) => {
  // Every still image becomes ten times as tall as it is wide.
  const tall =
    '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="600"><rect width="60" height="600"/></svg>'
  await page.route('**/api/assets/**', (route) => {
    if (route.request().resourceType() !== 'image') return route.continue()
    return route.fulfill({ contentType: 'image/svg+xml', body: tall })
  })
  // How far the artwork makes each slot taller than wide, or leaves it. Finds and measures the
  // images in one step, because moving artwork is removed as soon as it leaves the view.
  const stretched = (within: Locator) =>
    within.evaluate((node) =>
      Array.from(node.querySelectorAll('img'), (image) => {
        const slot = image.closest('.slot')!.getBoundingClientRect()
        const art = image.getBoundingClientRect()
        return Math.max(slot.height - slot.width, art.height - slot.height)
      }),
    )
  const expectSquare = async (within: Locator) => {
    await expect(within.locator('img').first()).toBeVisible()
    for (const extra of await stretched(within)) expect(extra).toBeLessThanOrEqual(1)
  }

  for (const size of [desktop, phone]) {
    await page.setViewportSize(size)
    await page.goto('/#/collections')
    await expectSquare(page.getByRole('main'))
    await openCollection(page, 'Telegram picks')
    await expectSquare(page.getByRole('main'))
    await page.getByRole('button', { name: 'Add stickers' }).click()
    const picker = page.getByRole('dialog')
    await picker.getByRole('button', { name: 'Choose stickers Garden Friends' }).click()
    await expect(picker.getByRole('checkbox').locator('img').first()).toBeVisible()
    await expectSquare(picker)
    await picker.getByRole('button', { name: 'Done' }).click()
    await page.goto('/#/library')
    const library = page.getByRole('region', { name: 'Telegram picks' })
    await library.locator('[data-sticker-slot]').first().scrollIntoViewIfNeeded()
    await expectSquare(library)
  }
})

// How far an element's content reaches past its own box, in either direction.
const overflow = (locator: Locator) =>
  locator.evaluate((node) =>
    Math.max(node.scrollHeight - node.clientHeight, node.scrollWidth - node.clientWidth),
  )

test('only the content scrolls, never the page around it', async ({ page }) => {
  for (const size of [desktop, phone]) {
    await page.setViewportSize(size)
    await openCollection(page, 'Telegram picks')
    const album = new URL(page.url()).hash
    for (const hash of [album, ...pages.map((name) => `#/${name}`)]) {
      await page.goto(`/${hash}`)
      await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible()
      // Let the content arrive before measuring the page around it.
      await page.waitForLoadState('networkidle')
      const where = `${hash} at ${size.width}px`
      expect(await overflow(page.locator('html')), where).toBeLessThanOrEqual(0)
    }
    // The library scrolls its list beneath the filters, so there the main area holds still too.
    await page.goto('/#/library')
    await expect(page.getByRole('region', { name: 'Telegram picks' })).toBeVisible()
    expect(await overflow(page.getByRole('main'))).toBeLessThanOrEqual(0)
  }
})
