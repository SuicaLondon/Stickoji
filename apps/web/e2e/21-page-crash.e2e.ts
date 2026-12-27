import type { Page } from '@playwright/test'
import { analysis, character } from '../src/testing/fixtures'
import { mockDashboard, refocus } from './mock-api'
import { api, expect, test } from './test'

const nav = (page: Page) => page.getByRole('navigation', { name: 'Main' })

test('a page that fails to render keeps the navigation and offers Reload', async ({
  page,
  consoleErrors,
}) => {
  const server = await mockDashboard(page)
  Object.assign(server['/characters'][0], { aliases: null })
  await page.goto('/#/characters')
  const main = page.getByRole('main')
  await expect(main.getByRole('alert')).toContainText('Something went wrong')
  await expect(main.getByRole('heading', { name: 'Characters', level: 1 })).toBeVisible()
  await expect(nav(page)).toBeVisible()
  expect(consoleErrors.splice(0)).toEqual([expect.stringContaining('<CharacterCard> component')])

  server['/characters'][0].aliases = []
  await main.getByRole('button', { name: 'Reload' }).click()
  await expect(main.getByRole('link', { name: /Mochi/ })).toBeVisible()
})

test('other pages still open, and the link of the failed page tries again', async ({
  page,
  consoleErrors,
}) => {
  const server = await mockDashboard(page)
  Object.assign(server['/characters'][0], { aliases: null })
  await page.goto('/#/characters')
  const main = page.getByRole('main')
  const alert = main.getByRole('alert')
  await expect(alert).toBeVisible()
  await nav(page).getByRole('link', { name: 'Collections' }).click()
  await expect(main.getByRole('link', { name: /Daily replies/ })).toBeVisible()
  await expect(alert).toBeHidden()

  const characters = nav(page).getByRole('link', { name: 'Characters' })
  await characters.click()
  await expect(alert).toBeVisible()
  expect(consoleErrors.splice(0)).toHaveLength(2)

  server['/characters'][0].aliases = []
  await characters.press('Enter')
  await expect(main.getByRole('link', { name: /Mochi/ })).toBeVisible()
})

test('a failed page left with Back reads its data again when its link is chosen', async ({
  page,
  consoleErrors,
}) => {
  const server = await mockDashboard(page)
  Object.assign(server['/characters'][0], { aliases: null })
  await page.goto('/#/collections')
  const main = page.getByRole('main')
  const characters = nav(page).getByRole('link', { name: 'Characters' })
  await characters.click()
  await expect(main.getByRole('alert')).toBeVisible()
  expect(consoleErrors.splice(0)).toHaveLength(1)
  await page.goBack()
  await expect(main.getByRole('link', { name: /Daily replies/ })).toBeVisible()

  server['/characters'][0].aliases = []
  await characters.click()
  await expect(main.getByRole('link', { name: /Mochi/ })).toBeVisible()
})

// The page being left follows the new address before the rest of the dashboard does. A character's
// page then becomes the directory for a moment, and fails on the other character.
test('a page that fails while it is left does not keep the next one from opening', async ({
  page,
  consoleErrors,
}) => {
  const server = await mockDashboard(page)
  server['/characters'].push(character('bad', { name: 'Bad', aliases: null as never }))
  await page.goto('/#/characters?character=mochi')
  const main = page.getByRole('main')
  await expect(main.getByRole('heading', { name: 'Mochi', level: 1 })).toBeVisible()
  await nav(page).getByRole('link', { name: 'Library' }).click()
  await expect(main.getByRole('heading', { name: 'Sticker library' })).toBeVisible()
  expect(consoleErrors.splice(0)).toEqual([expect.stringContaining('<CharacterCard> component')])
})

test('the link of the open page leaves its data alone while the page works', async ({ page }) => {
  await mockDashboard(page)
  await page.goto('/#/characters')
  await expect(page.getByRole('main').getByRole('link', { name: /Mochi/ })).toBeVisible()
  const reads: string[] = []
  page.on('request', (request) => reads.push(request.url()))
  await nav(page).getByRole('link', { name: 'Characters' }).click()
  await refocus(page, '/characters')
  expect(reads.filter((url) => url === api + '/characters')).toHaveLength(1)
})

for (const width of [390, 1024, 1280]) {
  test(`the navigation works after the inspector fails at ${width} px`, async ({
    page,
    consoleErrors,
  }) => {
    await page.setViewportSize({ width, height: 800 })
    const server = await mockDashboard(page)
    server['/stickers/history'][0].data = analysis({ tags: null as never })
    await page.goto('/#/library?sticker=cat')
    const main = page.getByRole('main')
    await expect(main.getByRole('alert')).toBeVisible()
    expect(consoleErrors.splice(0)).toEqual([expect.stringContaining('<TagList> component')])
    await nav(page).getByRole('link', { name: 'Library' }).click()
    await expect(main.getByRole('heading', { name: 'Sticker library' })).toBeVisible()
  })

  // The library follows the new address, and fails, before the rest of the dashboard does.
  test(`the navigation works after choosing a sticker fails at once at ${width} px`, async ({
    page,
    consoleErrors,
  }) => {
    await page.setViewportSize({ width, height: 800 })
    const server = await mockDashboard(page)
    Object.assign(server['/stickers'][1], { manual_tags: null })
    await page.goto('/')
    const main = page.getByRole('main')
    await main.locator('[data-sticker="dog"]').click()
    await expect(main.getByRole('alert')).toBeVisible()
    expect(consoleErrors.splice(0)).toEqual([expect.stringContaining('<TagEditor> component')])
    await nav(page).getByRole('link', { name: 'Library' }).click()
    await expect(main.getByRole('heading', { name: 'Sticker library' })).toBeVisible()
  })
}

test('a failure in the navigation shows the message instead of a blank screen', async ({
  page,
  consoleErrors,
}) => {
  await mockDashboard(page)
  const navItem = '**/src/components/shell/nav-item.tsx*'
  await page.route(navItem, (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: 'export function NavItem() { throw new Error("Synthetic navigation failure") }',
    }),
  )
  await page.goto('/#/characters')
  const main = page.getByRole('main')
  await expect(main.getByRole('alert')).toContainText('Something went wrong')
  await expect(main.getByRole('heading', { name: 'Stickoji', level: 1 })).toBeVisible()
  expect(consoleErrors.splice(0)).toEqual([expect.stringContaining('Synthetic navigation failure')])

  await page.unroute(navItem)
  await main.getByRole('button', { name: 'Reload' }).click()
  await expect(main.getByRole('link', { name: /Mochi/ })).toBeVisible()
})

// The navigation counts the stickers, so it keeps reading the bad record after the failure. A slow
// read then leaves time to fail on that record once more.
for (const address of ['/', '/#/library?sticker=cat'])
  test(`the wordmark opens the library again after it failed at ${address}`, async ({
    page,
    consoleErrors,
  }) => {
    const server = await mockDashboard(page)
    Object.assign(server['/stickers'][0], { digest: null })
    await page.goto(address)
    const main = page.getByRole('main')
    await expect(main.getByRole('alert')).toBeVisible()
    expect(consoleErrors.splice(0)).toHaveLength(1)
    await refocus(page, '/stickers/sync')

    server['/stickers'][0].digest = 'cat'
    await page.route(api + '/stickers/sync', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 500))
      return route.fallback()
    })
    await page.getByRole('link', { name: 'Stickoji', exact: true }).click()
    await expect(main.getByRole('heading', { name: 'Sticker library' })).toBeVisible()
  })

test.describe('in Traditional Chinese', () => {
  test.use({ locale: 'zh-TW' })
  test('the message and its button are translated', async ({ page, consoleErrors }) => {
    const server = await mockDashboard(page)
    Object.assign(server['/characters'][0], { aliases: null })
    await page.goto('/#/characters')
    const alert = page.getByRole('main').getByRole('alert')
    await expect(alert).toContainText('發生錯誤，無法顯示這個頁面。')
    await expect(alert.getByRole('button', { name: '重新載入' })).toBeVisible()
    expect(consoleErrors.splice(0)).toHaveLength(1)
  })
})
