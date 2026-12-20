import type { Locator } from '@playwright/test'
import { api, expect, seedCatalog, settle, stickers, test } from './test'

// Compare rendered frames so that a loaded but paused player cannot pass.
async function expectPlayback(art: Locator) {
  await expect(art).toBeInViewport({ ratio: 1 })
  const first = await art.screenshot()
  await expect.poll(async () => first.equals(await art.screenshot())).toBe(false)
}

test('the library displays existing analyzed sets and independent stickers', async ({ page }) => {
  await seedCatalog(page, 'cats')
  await seedCatalog(page, 'penguin')
  await settle(page)
  await page.goto('/#/library')
  await expect(page.getByRole('button', { name: /ごろごろ/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /謝謝你/ })).toBeVisible()
})

test('existing animated stickers can be previewed and analyzed later', async ({ page }) => {
  await seedCatalog(page, 'motion')
  const jobs = await (await page.request.get(`${api}/jobs`)).json()
  expect(jobs).toHaveLength(2)

  const all = await stickers(page)
  const byFormat = (format: string) => all.find((sticker) => sticker.format === format)!
  const tile = (format: string) =>
    page.getByRole('button', { name: byFormat(format).digest.slice(0, 6) })
  const video = tile('webm').locator('video')
  const tgs = tile('tgs').locator('svg[preserveAspectRatio]')
  const gif = tile('gif').locator('img')
  await page.setViewportSize({ width: 1280, height: 1050 })
  await page.goto('/#/library')
  for (const art of [video, tgs, gif]) await expectPlayback(art)

  const pause = page.getByRole('button', { name: 'Pause previews' })
  const play = page.getByRole('button', { name: 'Play previews' })
  await pause.press('Enter')
  await expect(play).toBeFocused()
  await expect(video).toHaveJSProperty('paused', true)
  await play.press('Space')
  await expectPlayback(video)

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(video).toHaveJSProperty('paused', true)
  await expect(gif).toHaveAttribute('src', `/api/assets/${byFormat('gif').digest}/preview`)
  const still = await tgs.screenshot()
  await expect(tile('jpeg').locator('img')).toHaveAttribute(
    'src',
    `/api/assets/${byFormat('jpeg').digest}`,
  )
  expect(still.equals(await tgs.screenshot())).toBe(true)
  await play.click()
  await expectPlayback(tgs)
  await pause.click()
  await expect(video).toHaveJSProperty('paused', true)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expectPlayback(video)

  await page.getByRole('button', { name: /Needs analysis/ }).click()
  const tiles = page.getByRole('region', { name: 'Not in a collection' }).getByRole('listitem')
  await expect(tiles).toHaveCount(4)
  await tile('gif').click()
  const inspector = page.getByRole('complementary')
  await expect(inspector.getByText('This sticker has no analysis yet.').first()).toBeVisible()
  // A sticker can be analyzed before assignment.
  const code = byFormat('gif').digest.slice(0, 6)
  const start = (name: string) => page.getByRole('button', { name: `Start analysis ${name}` })
  const dialog = (name: string) => page.getByRole('dialog', { name: `Analyze “${name}”?` })
  await start(code).click()
  await expect(dialog(code)).toContainText('1 sticker will join')
  await dialog(code).getByRole('button', { name: 'Cancel' }).click()

  const { id: collectionId } = await (
    await page.request.post(`${api}/collections`, { data: { name: 'Analysis review' } })
  ).json()
  const assignment = { collectionId, stickerId: byFormat('gif').id }
  expect(
    (
      await page.request.post(`${api}/collections/sticker`, {
        data: { ...assignment, mode: 'include' },
      })
    ).ok(),
  ).toBe(true)
  // The collection, its sticker set and the sticker share one button and one confirmation, on the
  // collection's page as in the library.
  const estimate = '1 sticker will join the analysis queue. Estimated cost up to $0.005000.'
  for (const address of [`collections?collection=${collectionId}`, 'library']) {
    await page.goto(`/#/${address}`)
    for (const name of ['Analysis review', 'Motion']) {
      const action = start(name).first()
      await action.click()
      if (name === 'Motion') await expect(dialog(name)).toContainText('4 stickers will join')
      else await expect(dialog(name)).toContainText(estimate)
      await dialog(name).getByRole('button', { name: 'Cancel' }).click()
      await expect(dialog(name)).toBeHidden()
      await expect(action).toBeFocused()
    }
  }
  await page.goto(`/#/library?sticker=${byFormat('gif').id}`)
  await start(code).click()
  await expect(dialog(code)).toContainText(estimate)
  await dialog(code).getByRole('button', { name: 'Queue analysis' }).click()
  await expect(inspector.getByText('Analysis queued.')).toBeVisible()
  await settle(page)
  // The collection is finished, while the rest of the set still needs analysis.
  await expect(start('Analysis review')).toHaveCount(0)
  await expect(start('Motion').first()).toBeEnabled()
  await page.getByRole('button', { name: 'Reanalyze… Analysis review' }).click()
  const repeat = page.getByRole('dialog', { name: 'Reanalyze “Analysis review”?' })
  await expect(repeat).toContainText(estimate)
  await expect(repeat).toContainText('History and manual tags are kept.')
  await repeat.getByRole('button', { name: 'Cancel' }).click()
  await expect(inspector.getByText('Bounces up and down, then settles.').first()).toBeVisible()
  await expect(inspector.getByText('Bye!').first()).toBeVisible()
  expect(
    (
      await page.request.post(`${api}/collections/sticker`, {
        data: { ...assignment, mode: 'inherit' },
      })
    ).ok(),
  ).toBe(true)
})

test.describe('animated collection artwork on touch screens', () => {
  test.use({ viewport: { width: 390, height: 560 }, hasTouch: true })

  test('plays only visible stickers and resumes on return without a tap', async ({ page }) => {
    // Put the synthetic set on its own page without changing the shared catalog.
    const sets: { id: string; name: string; stickers: string[] }[] = await (
      await page.request.get(`${api}/sets`)
    ).json()
    const motion = sets.find((set) => set.name === 'Motion')!
    await page.route('**/api/collections', (route) =>
      route.fulfill({ json: [{ id: 'album', name: 'Album', sets: [motion.id], overrides: [] }] }),
    )
    await page.route('**/api/scope', (route) =>
      route.fulfill({ json: { selectionRequired: false, stickerIds: motion.stickers } }),
    )
    const requests = new Set<string>()
    page.on('request', (request) => {
      const { pathname } = new URL(request.url())
      if (pathname.startsWith('/api/assets/')) requests.add(pathname)
    })
    await page.goto('/#/collections?collection=album')
    const cover = page.locator('main header img')
    const group = page.getByRole('group', { name: 'Motion' })
    const members = group.getByRole('list')
    const gif = members.getByRole('link').first().locator('img')
    const video = members.locator('video')
    const tgs = members.locator('svg[preserveAspectRatio]')
    await expectPlayback(cover)
    await expect(members).not.toBeInViewport()
    expect([...requests]).toEqual([await cover.getAttribute('src')])

    const scrollToSet = () => group.evaluate((node) => node.scrollIntoView({ block: 'end' }))
    await scrollToSet()
    await expect(cover).toHaveCount(0)
    for (const art of [video, tgs, gif]) await expectPlayback(art)
    await page.getByRole('main').evaluate((node) => node.scrollTo(0, 0))
    await expectPlayback(cover)
    for (const art of [video, tgs, gif]) await expect(art).toHaveCount(0)
    await scrollToSet()
    for (const art of [video, tgs, gif]) await expectPlayback(art)
    await page.getByRole('button', { name: 'Pause previews' }).tap()
    await expect(video).toHaveJSProperty('paused', true)
    await page.getByRole('button', { name: 'Play previews' }).tap()
    await expectPlayback(video)
    await video.tap()
    const drawer = page.getByRole('complementary')
    await expect(drawer).toBeVisible()
    await drawer.getByRole('button', { name: 'Pause previews' }).tap()
    await expect(drawer.locator('video')).toHaveJSProperty('paused', true)
    await drawer.getByRole('button', { name: 'Play previews' }).tap()
    await expectPlayback(drawer.locator('video'))
  })

  test('a direct review link lets a reduced-motion user play the sticker inside the sheet', async ({
    page,
  }) => {
    const gif = (await stickers(page)).find((sticker) => sticker.format === 'gif')!
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(`/#/library?sticker=${gif.id}&analysis=review`)
    const sheet = page.getByRole('dialog')
    const art = sheet.locator('img').first()
    await expect(art).toHaveAttribute('src', `/api/assets/${gif.digest}/preview`)
    await sheet.getByRole('button', { name: 'Play previews' }).press('Enter')
    await expectPlayback(art)
    await sheet.getByRole('button', { name: 'Pause previews' }).tap()
    await expect(art).toHaveAttribute('src', `/api/assets/${gif.digest}/preview`)
    await page.keyboard.press('Escape')
    await expect(sheet).toBeHidden()
    const drawer = page.getByRole('complementary')
    await drawer.getByRole('button', { name: 'Play previews' }).tap()
    await expectPlayback(drawer.locator('img').first())
  })
})
