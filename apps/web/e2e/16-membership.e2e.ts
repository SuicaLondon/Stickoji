import type { Page } from '@playwright/test'
import { collection, sticker, stickerSet } from '../src/testing/fixtures'
import { fail, hold, mockDashboard, refocus } from './mock-api'
import { api, expect, test } from './test'

const lookups = ['/sets', '/collections', '/scope']

// The page behind the inspector and its other sections report failures of their own.
const memberships = (page: Page, title = 'Collections') =>
  page
    .getByRole('complementary')
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: title, exact: true }) })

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
    const outage = await fail(page, lookup)
    await page.goto('/#/library?sticker=cat')
    const section = memberships(page)
    await expect(section.getByRole('alert')).toContainText(
      'The collections that list this sticker could not be loaded.',
    )
    // Nothing half-known stands beside the failure.
    await expect(section).not.toContainText('Not in')
    await expect(section.getByRole('listitem')).toHaveCount(0)

    await outage.dispose()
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
    const outage = await fail(page, lookup)
    await refocus(page, lookup)
    await expect(section.getByRole('alert')).toContainText(
      'The collections that list this sticker could not be loaded.',
    )
    await expect(
      section.getByRole('listitem').filter({ hasText: /^Daily replies.*searchable$/ }),
    ).toBeVisible()
    await expect(section.getByText(/^Cats( · Cats two)?$/)).toBeVisible()

    await outage.dispose()
    await section.getByRole('button', { name: 'Retry' }).click()
    await expect(section.getByRole('listitem')).toHaveText([
      daily,
      /^Evenings\s*directly included\s*searchable$/,
    ])
    await expect(section.getByText('Cats · Cats two')).toBeVisible()
    await expect(section.getByRole('alert')).toHaveCount(0)
  })

// Another admin excludes the sticker from Daily replies. Only one lookup brings that at first.
const viaSet = /^Daily replies\s*via followed set\s*searchable$/
const excluded = /^Daily replies\s*excluded here$/

for (const lookup of ['/collections', '/scope'])
  test(`an exclusion half known after a failed ${lookup} keeps the last answer`, async ({
    page,
  }) => {
    const server = await mockDashboard(page)
    await page.goto('/#/library?sticker=cat')
    const section = memberships(page)
    const rows = section.getByRole('listitem')
    await expect(rows).toHaveText([viaSet])

    server['/collections'][0].overrides = [{ stickerId: 'cat', mode: 'exclude' }]
    server['/scope'][0].stickerIds = []
    const outage = await fail(page, lookup)
    await refocus(page, lookup)
    const failure = section.getByRole('alert')
    await expect(failure).toContainText(
      'The collections that list this sticker could not be loaded.',
    )
    await expect(rows).toHaveText([viaSet])

    // Opened again, it has no earlier answer to show.
    await page.goto('/#/library')
    await expect(section).toHaveCount(0)
    await page.goto('/#/library?sticker=cat')
    await expect(failure).toBeVisible()
    await expect(rows).toHaveCount(0)
    await expect(section).not.toContainText('Not in any collection')

    // Opening it asked again, and that has to fail as well before the outage ends.
    const retry = section.getByRole('button', { name: 'Retry' })
    await expect(retry).toBeEnabled()
    await outage.dispose()
    await retry.click()
    await expect(rows).toHaveText([excluded])
    await expect(failure).toHaveCount(0)
  })

test('an exclusion made between two lookups keeps the last answer until both name it', async ({
  page,
}) => {
  const server = await mockDashboard(page)
  await page.goto('/#/library?sticker=cat')
  const section = memberships(page)
  const rows = section.getByRole('listitem')
  await expect(rows).toHaveText([viaSet])

  // The members were read just before the exclusion, and its rule just after.
  server['/collections'][0].overrides = [{ stickerId: 'cat', mode: 'exclude' }]
  await refocus(page, '/collections')
  await expect(section.getByRole('alert')).toBeVisible()
  await expect(rows).toHaveText([viaSet])

  server['/scope'][0].stickerIds = []
  await section.getByRole('button', { name: 'Retry' }).click()
  await expect(rows).toHaveText([excluded])
  await expect(section.getByRole('alert')).toHaveCount(0)
})

test('one retry also finds an exclusion made since the members failed to load', async ({
  page,
}) => {
  const server = await mockDashboard(page)
  const outage = await fail(page, '/scope')
  await page.goto('/#/library?sticker=cat')
  const section = memberships(page)
  const failure = section.getByRole('alert')
  await expect(failure).toBeVisible()

  server['/collections'][0].overrides = [{ stickerId: 'cat', mode: 'exclude' }]
  server['/scope'][0].stickerIds = []
  await outage.dispose()
  await section.getByRole('button', { name: 'Retry' }).click()
  await expect(section.getByRole('listitem')).toHaveText([excluded])
  await expect(failure).toHaveCount(0)
})

// Another admin stops Daily replies from following the set, its only rule for the sticker.
for (const [first, second] of [
  ['/sets', '/collections'],
  ['/collections', '/sets'],
])
  test(`a set unfollowed before the members fail to load keeps the last answer: ${first} first`, async ({
    page,
  }) => {
    const server = await mockDashboard(page)
    await page.goto('/#/library?sticker=cat')
    const section = memberships(page)
    const rows = section.getByRole('listitem')
    await expect(rows).toHaveText([viaSet])

    server['/collections'][0].sets = []
    server['/scope'][0].stickerIds = []
    const outage = await fail(page, '/scope')
    const release = await hold(page, second)
    await refocus(page, first)
    // The page takes a moment to show it.
    await page.waitForTimeout(300)
    release()
    await expect(section.getByRole('alert')).toBeVisible()
    await expect(rows).toHaveText([viaSet])

    await outage.dispose()
    await section.getByRole('button', { name: 'Retry' }).click()
    await expect(section).toContainText('Not in any collection. It cannot appear in search.')
    await expect(rows).toHaveCount(0)
    await expect(section.getByRole('alert')).toHaveCount(0)
  })

test('a set unfollowed after the members loaded keeps the last answer until they load again', async ({
  page,
}) => {
  const server = await mockDashboard(page)
  await page.goto('/#/library?sticker=cat')
  const section = memberships(page)
  const rows = section.getByRole('listitem')
  await expect(rows).toHaveText([viaSet])

  server['/collections'][0].sets = []
  const rules = await Promise.all(['/sets', '/collections'].map((lookup) => hold(page, lookup)))
  await refocus(page, '/scope')
  for (const release of rules) release()
  await expect(section.getByRole('alert')).toBeVisible()
  await expect(rows).toHaveText([viaSet])

  server['/scope'][0].stickerIds = []
  await section.getByRole('button', { name: 'Retry' }).click()
  await expect(section).toContainText('Not in any collection. It cannot appear in search.')
  await expect(rows).toHaveCount(0)
  await expect(section.getByRole('alert')).toHaveCount(0)
})

// An unfollow made here reads the rules and the members again, but not the sets.
for (const failing of [false, true])
  test(`a sticker opened after its set was unfollowed here is not searchable: members failing ${failing}`, async ({
    page,
  }) => {
    const server = await mockDashboard(page)
    await page.route(api + '/collections/set', (route) => {
      server['/collections'][0].sets = []
      server['/scope'][0].stickerIds = []
      return route.fulfill({ json: { ok: true } })
    })
    await page.goto('/#/collections?collection=daily')
    const unfollow = page.getByRole('button', { name: 'Unfollow Cats' })
    await expect(unfollow).toBeVisible()
    if (failing) await fail(page, '/scope')
    const release = await hold(page, '/scope')
    const rules = page.waitForResponse(api + '/collections')
    await unfollow.click()
    await rules

    await page.goto('/#/library?sticker=cat')
    const section = memberships(page)
    await expect(section.getByRole('status')).toBeVisible()
    release()
    if (failing) await expect(section.getByRole('alert')).toBeVisible()
    else await expect(section).toContainText('Not in any collection. It cannot appear in search.')
    await expect(section.getByRole('listitem')).toHaveCount(0)
  })

test('a collection found by half a refresh replaces the search warning at once', async ({
  page,
}) => {
  const server = await mockDashboard(page)
  await page.goto('/#/library?sticker=dog')
  const section = memberships(page)
  await expect(section).toContainText('Not in any collection')

  server['/collections'][0].overrides = [{ stickerId: 'dog', mode: 'include' }]
  server['/scope'][0].stickerIds.push('dog')
  await hold(page, '/sets')
  await refocus(page, '/scope')
  const included = /^Daily replies\s*directly included\s*searchable$/
  await expect(section.getByRole('listitem')).toHaveText([included])
})

test('a sticker added after the rules loaded is searchable once its members load', async ({
  page,
}) => {
  const server = await mockDashboard(page)
  await page.goto('/#/library?sticker=dog')
  const section = memberships(page)
  await expect(section).toContainText('Not in any collection')

  const release = await hold(page, '/scope')
  await refocus(page, '/collections')
  server['/scope'][0].stickerIds.push('dog')
  release()
  await expect(section.getByRole('listitem')).toHaveText([/^Daily replies\s*searchable$/])
  await expect(section.getByRole('alert')).toHaveCount(0)
})

test('a sticker in no collection opens with its search warning, and a failed refresh keeps it', async ({
  page,
}) => {
  const server = await mockDashboard(page)
  server['/sets'].push({ ...stickerSet('dogs', ['dog'], 'Dogs'), context: '' })
  await page.goto('/#/library')
  await expect(page.locator('[data-sticker="dog"]')).toBeVisible()
  await page.waitForLoadState('networkidle')
  // Opening it asks for every lookup again, and the last answers are enough meanwhile.
  const releases = await Promise.all(lookups.map((lookup) => hold(page, lookup)))
  await page.locator('[data-sticker="dog"]').click()
  const warning = memberships(page).getByText('Not in any collection. It cannot appear in search.')
  await expect(warning).toBeVisible()

  for (const release of releases) release()
  for (const lookup of lookups) await fail(page, lookup)
  await refocus(page, '/scope')
  await expect(memberships(page).getByRole('alert')).toBeVisible()
  await expect(warning).toBeVisible()
})

test('a sticker in no set keeps its answer through a refresh, also when that fails', async ({
  page,
}) => {
  await mockDashboard(page)
  await page.goto('/#/library?sticker=dog')
  const section = memberships(page)
  const answer = ['Not in a sticker set', 'Not in any collection. It cannot appear in search.']
  for (const text of answer) await expect(section.getByText(text)).toBeVisible()

  await fail(page, '/sets')
  const release = await hold(page, '/sets')
  const refreshing = page.waitForRequest(api + '/sets')
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
  await refreshing
  for (const text of answer) await expect(section.getByText(text)).toBeVisible()
  release()
  await expect(section.getByRole('alert')).toBeVisible()
  for (const text of answer) await expect(section.getByText(text)).toBeVisible()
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
    const [answerSets, ...releases] = await Promise.all(lookups.map((lookup) => hold(page, lookup)))
    await refocus(page, '/stickers/sync')
    await page.goto('/#/library?sticker=owl')
    const section = memberships(page)
    await expect(section.getByRole('status')).toHaveText('Loading…')
    await expect(section).not.toContainText('Not in')

    answerSets()
    await expect(section).toContainText('Owls')
    await expect(section.getByRole('status')).toHaveText('Loading…')
    await expect(section).not.toContainText('Not in')

    for (const release of releases) release()
    await expect(section.getByRole('listitem')).toHaveText([/^Daily replies.*searchable$/])
    await expect(section.getByRole('status')).toHaveCount(0)
  })

  test('is not called unassigned while only its members still load', async ({ page }) => {
    const [answerSets, answerRules, answerMembers] = await Promise.all(
      lookups.map((lookup) => hold(page, lookup)),
    )
    await refocus(page, '/stickers/sync')
    await page.goto('/#/library?sticker=owl')
    const section = memberships(page)
    // The rules arrive before the set that they follow.
    const rules = page.waitForResponse(api + '/collections')
    answerRules()
    await rules
    answerSets()
    await expect(section).toContainText('Owls')
    await expect(section.getByRole('status')).toHaveText('Loading…')
    await expect(section).not.toContainText('Not in')

    answerMembers()
    await expect(section.getByRole('listitem')).toHaveText([/^Daily replies.*searchable$/])
    await expect(section.getByRole('status')).toHaveCount(0)
  })

  test('is not called unassigned when its set cannot be loaded', async ({ page }) => {
    const outage = await fail(page, '/sets')
    await refocus(page, '/stickers/sync')
    await page.goto('/#/library?sticker=owl')
    const section = memberships(page)
    await expect(section.getByRole('alert')).toBeVisible()
    await expect(section.getByRole('listitem')).toHaveText([/^Daily replies\s*searchable$/])
    await expect(section).not.toContainText('Not in')

    await outage.dispose()
    await section.getByRole('button', { name: 'Retry' }).click()
    await expect(section).toContainText('Owls')
    await expect(section.getByRole('alert')).toHaveCount(0)
  })

  test('is not called unassigned when only its set can be loaded', async ({ page }) => {
    const outages = await Promise.all(['/collections', '/scope'].map((path) => fail(page, path)))
    await refocus(page, '/stickers/sync')
    await page.goto('/#/library?sticker=owl')
    const section = memberships(page)
    await expect(section.getByRole('alert')).toBeVisible()
    await expect(section).toContainText('Owls')
    await expect(section).not.toContainText('Not in')

    for (const outage of outages) await outage.dispose()
    await section.getByRole('button', { name: 'Retry' }).click()
    await expect(section.getByRole('listitem')).toHaveText([/^Daily replies.*searchable$/])
    await expect(section.getByRole('alert')).toHaveCount(0)
  })
})

test('a sticker imported just before the connection dropped is not called unassigned', async ({
  page,
}) => {
  const server = await mockDashboard(page)
  await page.goto('/#/library?sticker=dog')
  const section = memberships(page)
  await expect(section).toContainText('Not in any collection')
  await refocus(page, '/stickers/sync')
  await page.waitForLoadState('networkidle')
  const answer = await hold(page, '/stickers/sync')
  const asked = page.waitForRequest(api + '/stickers/sync')
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
  await asked
  await page.context().setOffline(true)
  server['/stickers'].push(sticker('owl'))
  server['/sets'].push({ ...stickerSet('owls', ['owl'], 'Owls'), context: '' })
  server['/collections'][0].sets.push('owls')
  server['/scope'][0].stickerIds.push('owl')
  // The last answer to arrive. The lookups it asks for wait for the connection.
  answer()
  await page.locator('[data-sticker="owl"]').click()
  await expect(section.getByRole('status')).toHaveText('Loading…')
  await expect(section).not.toContainText('Not in')

  await page.context().setOffline(false)
  await expect(section.getByRole('listitem')).toHaveText([/^Daily replies.*searchable$/])
  await expect(section).toContainText('Owls')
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

test('a collection listed without its members does not read as none, and an earlier answer stays', async ({
  page,
}) => {
  const server = await mockDashboard(page)
  // The members were read just before another admin created this collection.
  server['/collections'].push(collection('evenings', { name: 'Evenings' }))
  await page.goto('/#/library?sticker=dog')
  await page.waitForLoadState('networkidle')
  const section = memberships(page)
  const failure = section.getByRole('alert')
  const retry = section.getByRole('button', { name: 'Retry' })
  const none = section.getByText('Not in any collection. It cannot appear in search.')
  await expect(failure).toBeVisible()
  await expect(none).toBeHidden()

  // The members are still missing while the retry waits for them.
  const release = await hold(page, '/scope')
  const listed = page.waitForResponse(api + '/collections')
  await retry.click()
  await listed
  await expect(none).toBeHidden()
  server['/scope'].push({ collectionId: 'evenings', stickerIds: [] })
  release()
  await expect(none).toBeVisible()
  await expect(failure).toHaveCount(0)

  // Another one arrives the same way, now that the answer is known.
  const mornings = collection('mornings', { name: 'Mornings' })
  server['/collections'].push(mornings)
  await refocus(page, '/collections')
  await expect(failure).toBeVisible()
  await expect(none).toBeVisible()

  // Its rule for the sticker arrives before its members. Only those can call it searchable.
  mornings.overrides.push({ stickerId: 'dog', mode: 'include' })
  await refocus(page, '/collections')
  await expect(failure).toBeVisible()
  await expect(section.getByText('searchable', { exact: true })).toBeHidden()
  server['/scope'].push({ collectionId: 'mornings', stickerIds: ['dog'] })
  await retry.click()
  await expect(section.getByRole('listitem')).toHaveText([
    /^Mornings\s*directly included\s*searchable$/,
  ])
  await expect(failure).toHaveCount(0)
})

for (const { layout, viewport } of [
  { layout: 'desktop', viewport: { width: 1280, height: 720 } },
  { layout: 'drawer', viewport: { width: 1024, height: 768 } },
  { layout: 'phone', viewport: { width: 390, height: 844 } },
])
  test(`the keyboard reaches Retry in the ${layout} inspector`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await mockDashboard(page)
    const outage = await fail(page, '/scope')
    await page.goto('/#/library?sticker=cat')
    const section = memberships(page)
    const retry = section.getByRole('button', { name: 'Retry' })
    await expect(retry).toBeVisible()
    await expect(async () => {
      await page.keyboard.press('Tab')
      await expect(retry).toBeFocused({ timeout: 100 })
    }).toPass({ intervals: [0] })
    await expect(retry).toBeInViewport({ ratio: 1 })

    await outage.dispose()
    await page.keyboard.press('Enter')
    await expect(section.getByText('searchable', { exact: true })).toBeVisible()
  })

test.describe('in Traditional Chinese', () => {
  test.use({ locale: 'zh-TW' })

  test('a slow lookup that fails explains itself', async ({ page }) => {
    await mockDashboard(page)
    await fail(page, '/scope')
    const release = await hold(page, '/scope')
    await page.goto('/#/library?sticker=cat')
    const section = memberships(page, '收藏集')
    await expect(section.getByRole('status')).toHaveText('載入中…')
    release()
    await expect(section.getByRole('alert')).toContainText('無法載入收錄這張貼圖的收藏集。')
    await expect(section.getByRole('button', { name: '重試' })).toBeVisible()
  })
})
