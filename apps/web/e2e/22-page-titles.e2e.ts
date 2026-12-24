import { mockDashboard, refocus } from './mock-api'
import { api, expect, test } from './test'

const signedIn = (role: 'owner' | 'admin') => ({
  mode: 'telegram',
  account: { userId: '456', role },
})

// Every page, as its link in the navigation names it on a wide screen.
const pages = {
  'en-US': [
    'Library',
    'Import',
    'Collections',
    'Characters',
    'Analysis queue',
    'Search playground',
    'Usage & settings',
    'Management',
  ],
  'zh-TW': ['貼圖庫', '匯入', '收藏集', '角色', '分析佇列', '搜尋測試', '用量與設定', '管理'],
}

for (const [locale, names] of Object.entries(pages)) {
  test.describe(locale, () => {
    test.use({ locale })

    test('each page gives the tab its name in the navigation', async ({ page }) => {
      const server = await mockDashboard(page)
      server['/auth/session'] = signedIn('owner')
      await page.goto('/')
      const navigation = page.getByRole('banner').getByRole('navigation')
      await expect(navigation.getByRole('link')).toHaveCount(names.length)
      for (const name of names) {
        await navigation.getByRole('link', { name }).click()
        await expect(page).toHaveTitle(`${name} · Stickoji`)
      }
    })

    test('a collection and a character give the tab their own name', async ({ page }) => {
      await mockDashboard(page)
      await page.goto('/#/collections')
      await page.getByRole('main').getByRole('link', { name: 'Daily replies' }).click()
      await expect(page).toHaveTitle('Daily replies · Stickoji')
      await page.goto('/#/characters')
      await page.getByRole('main').getByRole('link', { name: 'Mochi' }).click()
      await expect(page).toHaveTitle('Mochi · Stickoji')
    })
  })
}

test('Back, Forward and the language switch change the title together with the page', async ({
  page,
}) => {
  // Reads the title once, without waiting, so it must be right as soon as the page shows.
  const shows = async (name: string) => {
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
    expect(await page.title()).toBe(`${name} · Stickoji`)
  }
  await mockDashboard(page)
  await page.goto('/#/collections?collection=daily')
  await shows('Daily replies')
  // From here on, reading the collections never finishes.
  await page.route(api + '/collections', () => {})
  await page.getByRole('link', { name: 'Analysis queue' }).click()
  await shows('Analysis queue')
  await page.goBack()
  await shows('Daily replies')
  await page.goForward()
  await shows('Analysis queue')
  await page.getByLabel('Interface language').selectOption('zh-TW')
  await shows('分析佇列')
  await page.goBack()
  await shows('Daily replies')
})

test('the title follows a collection that loads, then is renamed and deleted elsewhere', async ({
  page,
}) => {
  const server = await mockDashboard(page)
  let answer = () => {}
  const answered = new Promise<void>((resolve) => {
    answer = resolve
  })
  await page.route(api + '/collections', async (route) => {
    await answered
    return route.fallback()
  })
  await page.goto('/#/collections?collection=daily')
  await expect(page).toHaveTitle('Collections · Stickoji')
  answer()
  await expect(page).toHaveTitle('Daily replies · Stickoji')
  server['/collections'][0]!.name = 'Evening replies'
  await refocus(page, '/collections')
  await expect(page).toHaveTitle('Evening replies · Stickoji')
  server['/collections'].pop()
  await refocus(page, '/collections')
  await expect(page).toHaveTitle('Collections · Stickoji')
})

test('a new or missing character is titled as the Characters page', async ({ page }) => {
  await mockDashboard(page)
  for (const query of ['character=new&collection=daily', 'character=gone']) {
    await page.goto('/#/characters?character=mochi')
    await expect(page).toHaveTitle('Mochi · Stickoji')
    await page.goto('/#/characters?' + query)
    await expect(page).toHaveTitle('Characters · Stickoji')
  }
})

test('an address the admin cannot open is titled as the library it shows', async ({ page }) => {
  const server = await mockDashboard(page)
  server['/auth/session'] = signedIn('admin')
  for (const address of ['usage', 'management?tab=keys', 'nowhere']) {
    await page.goto('/#/import')
    await expect(page).toHaveTitle('Import · Stickoji')
    await page.goto('/#/' + address)
    await expect(page.getByRole('heading', { name: 'Sticker library' })).toBeVisible()
    await expect(page).toHaveTitle('Library · Stickoji')
  }
})

test('the sign-in screen is titled Stickoji, before signing in and after signing out', async ({
  page,
}) => {
  const server = await mockDashboard(page)
  server['/auth/session'] = { mode: 'telegram', account: null }
  await page.goto('/#/collections?collection=daily')
  const signIn = page.getByRole('link', { name: 'Sign in with Telegram' })
  await expect(signIn).toBeVisible()
  await expect(page).toHaveTitle('Stickoji')
  server['/auth/session'] = signedIn('admin')
  await page.reload()
  await expect(page).toHaveTitle('Daily replies · Stickoji')
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(signIn).toBeVisible()
  await expect(page).toHaveTitle('Stickoji')
  await page.getByLabel('Interface language').selectOption('zh-TW')
  await expect(page).toHaveTitle('Stickoji')
})

test('the short names on a phone keep the full title', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockDashboard(page)
  await page.goto('/')
  await page.getByRole('link', { name: 'Queue', exact: true }).click()
  await expect(page).toHaveTitle('Analysis queue · Stickoji')
})
