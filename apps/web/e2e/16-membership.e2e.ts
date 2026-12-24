import type { Page, Route } from '@playwright/test'
import { collection, sticker, stickerSet } from '../src/testing/fixtures'
import { mockDashboard, refocus } from './mock-api'
import { api, expect, test } from './test'

const lookups = ['/sets', '/collections', '/scope']
const down = (route: Route) => route.fulfill({ status: 503, json: { error: 'Down.' } })

// The page behind the inspector and its other sections report failures of their own.
const memberships = (page: Page, title = 'Collections') =>
  page
    .getByRole('complementary')
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: title, exact: true }) })

// Keeps a lookup waiting until the returned function is called.
async function hold(page: Page, lookup: string) {
  let release = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(api + lookup, async (route) => {
    await held
    await route.fallback()
  })
  return release
}

for (const lookup of lookups)
  test(`a slow ${lookup} shows as loading before any membership`, async ({ page }) => {
    await mockDashboard(page)
    const release = await hold(page, lookup)
    const answered = lookups
      .filter((path) => path !== lookup)
      .map((path) => page.waitForResponse(api + path))
    await page.goto('/#/library?sticker=dog')
    await Promise.all(answered)
    const section = memberships(page)
    await expect(section.getByRole('status')).toHaveText('Loading…')
    await expect(section).not.toContainText('Not in')

    release()
    await expect(section).toContainText('Not in a sticker set')
    await expect(section).toContainText('Not in any collection. It cannot appear in search.')
    await expect(section.getByRole('status')).toHaveCount(0)
  })

for (const lookup of lookups)
  test(`a failed ${lookup} offers a retry that shows the membership`, async ({ page }) => {
    const server = await mockDashboard(page)
    server['/collections'].push(
      collection('archive', {
        name: 'Archive',
        sets: ['cats'],
        overrides: [{ stickerId: 'cat', mode: 'exclude' }],
      }),
    )
    server['/scope'].push({ collectionId: 'archive', stickerIds: [] })
    await page.route(api + lookup, down)
    await page.goto('/#/library?sticker=cat')
    const section = memberships(page)
    await expect(section.getByRole('alert')).toContainText(
      'The collections that list this sticker could not be loaded.',
    )
    // Nothing half-known stands beside the failure.
    await expect(section).not.toContainText('Not in')
    await expect(section.getByRole('listitem')).toHaveCount(0)

    await page.unroute(api + lookup, down)
    await section.getByRole('button', { name: 'Retry' }).click()
    await expect(section.getByRole('listitem')).toHaveText([
      /^Daily replies\s*via followed set\s*searchable$/,
      /^Archive\s*excluded here$/,
    ])
    await expect(section.getByText('Cats', { exact: true })).toBeVisible()
    await expect(section.getByRole('alert')).toHaveCount(0)
  })

for (const lookup of lookups)
  test(`a failed ${lookup} refresh keeps the last known membership`, async ({ page }) => {
    const server = await mockDashboard(page)
    await page.goto('/#/library?sticker=cat')
    const section = memberships(page)
    const daily = /^Daily replies\s*via followed set\s*searchable$/
    await expect(section.getByRole('listitem')).toHaveText([daily])

    // Another admin imports a second set with the sticker, lets Daily replies follow that one
    // instead, and adds the sticker to a new collection.
    server['/sets'].push({ ...stickerSet('cats-two', ['cat'], 'Cats two'), context: '' })
    server['/collections'][0].sets = ['cats-two']
    server['/collections'].push(
      collection('evenings', {
        name: 'Evenings',
        overrides: [{ stickerId: 'cat', mode: 'include' }],
      }),
    )
    server['/scope'].push({ collectionId: 'evenings', stickerIds: ['cat'] })
    await page.route(api + lookup, down)
    await refocus(page, lookup)
    await expect(section.getByRole('alert')).toContainText(
      'The collections that list this sticker could not be loaded.',
    )
    await expect(
      section.getByRole('listitem').filter({ hasText: /^Daily replies.*searchable$/ }),
    ).toBeVisible()
    await expect(section.getByText(/^Cats( · Cats two)?$/)).toBeVisible()

    await page.unroute(api + lookup, down)
    await section.getByRole('button', { name: 'Retry' }).click()
    await expect(section.getByRole('listitem')).toHaveText([
      daily,
      /^Evenings\s*directly included\s*searchable$/,
    ])
    await expect(section.getByText('Cats · Cats two')).toBeVisible()
    await expect(section.getByRole('alert')).toHaveCount(0)
  })

test('a failed refresh keeps the search warning of a sticker in no collection', async ({
  page,
}) => {
  const server = await mockDashboard(page)
  server['/sets'].push({ ...stickerSet('dogs', ['dog'], 'Dogs'), context: '' })
  await page.goto('/#/library?sticker=dog')
  const warning = memberships(page).getByText('Not in any collection. It cannot appear in search.')
  await expect(warning).toBeVisible()

  for (const lookup of lookups) await page.route(api + lookup, down)
  await refocus(page, '/scope')
  await expect(memberships(page).getByRole('alert')).toBeVisible()
  await expect(warning).toBeVisible()
})

test.describe('a sticker another admin just imported', () => {
  // Its set is followed by Daily replies. The lookups last answered before the import.
  test.beforeEach(async ({ page }) => {
    const server = await mockDashboard(page)
    await page.goto('/#/library?sticker=dog')
    await expect(memberships(page)).toContainText('Not in any collection')
    server['/stickers'].push(sticker('owl'))
    server['/sets'].push({ ...stickerSet('owls', ['owl'], 'Owls'), context: '' })
    server['/collections'][0].sets.push('owls')
    server['/scope'][0].stickerIds.push('owl')
  })

  test('shows as loading until the lookups name it', async ({ page }) => {
    const releases = await Promise.all(lookups.map((lookup) => hold(page, lookup)))
    await refocus(page, '/stickers/sync')
    await page.goto('/#/library?sticker=owl')
    const section = memberships(page)
    await expect(section.getByRole('status')).toHaveText('Loading…')
    await expect(section).not.toContainText('Not in')

    for (const release of releases) release()
    await expect(section).toContainText('Owls')
    await expect(section.getByRole('listitem')).toHaveText([/^Daily replies.*searchable$/])
    await expect(section.getByRole('status')).toHaveCount(0)
  })

  test('is not called unassigned when its set cannot be loaded', async ({ page }) => {
    await page.route(api + '/sets', down)
    await refocus(page, '/stickers/sync')
    await page.goto('/#/library?sticker=owl')
    const section = memberships(page)
    await expect(section.getByRole('alert')).toBeVisible()
    await expect(section.getByRole('listitem')).toHaveText([/^Daily replies\s*searchable$/])
    await expect(section).not.toContainText('Not in')

    await page.unroute(api + '/sets', down)
    await section.getByRole('button', { name: 'Retry' }).click()
    await expect(section).toContainText('Owls')
    await expect(section.getByRole('alert')).toHaveCount(0)
  })
})

test('a collection created between two lookups does not read as none', async ({ page }) => {
  const server = await mockDashboard(page)
  server['/scope'].push({ collectionId: 'evenings', stickerIds: ['dog'] })
  await page.goto('/#/library?sticker=dog')
  const section = memberships(page)
  await expect(section.getByRole('alert')).toBeVisible()
  await expect(section).not.toContainText('Not in any collection')

  server['/collections'].push(
    collection('evenings', {
      name: 'Evenings',
      overrides: [{ stickerId: 'dog', mode: 'include' }],
    }),
  )
  await section.getByRole('button', { name: 'Retry' }).click()
  await expect(section.getByRole('listitem')).toHaveText([
    /^Evenings\s*directly included\s*searchable$/,
  ])
  await expect(section.getByRole('alert')).toHaveCount(0)
})

for (const { layout, viewport } of [
  { layout: 'desktop', viewport: { width: 1280, height: 720 } },
  { layout: 'drawer', viewport: { width: 1024, height: 768 } },
  { layout: 'phone', viewport: { width: 390, height: 844 } },
])
  test(`the keyboard reaches Retry in the ${layout} inspector`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await mockDashboard(page)
    await page.route(api + '/scope', down)
    await page.goto('/#/library?sticker=cat')
    const section = memberships(page)
    const retry = section.getByRole('button', { name: 'Retry' })
    await expect(retry).toBeVisible()
    await expect(async () => {
      await page.keyboard.press('Tab')
      await expect(retry).toBeFocused({ timeout: 100 })
    }).toPass({ intervals: [0] })
    await expect(retry).toBeInViewport({ ratio: 1 })

    await page.unroute(api + '/scope', down)
    await page.keyboard.press('Enter')
    await expect(section.getByText('searchable', { exact: true })).toBeVisible()
  })

test.describe('in Traditional Chinese', () => {
  test.use({ locale: 'zh-TW' })

  test('a slow lookup that fails explains itself', async ({ page }) => {
    await mockDashboard(page)
    await page.route(api + '/scope', down)
    const release = await hold(page, '/scope')
    await page.goto('/#/library?sticker=cat')
    const section = memberships(page, '收藏集')
    await expect(section.getByRole('status')).toHaveText('載入中…')
    release()
    await expect(section.getByRole('alert')).toContainText('無法載入收錄這張貼圖的收藏集。')
    await expect(section.getByRole('button', { name: '重試' })).toBeVisible()
  })
})
