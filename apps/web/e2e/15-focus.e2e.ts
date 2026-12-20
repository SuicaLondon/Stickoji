import { collection, sticker, stickerSet } from '../src/testing/fixtures'
import { api, expect, test } from './test'

test.beforeEach(async ({ page }) => {
  await page.route(api + '/**', (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/auth/session')
      return route.fulfill({ json: { mode: 'local', account: null } })
    if (path === '/api/jobs/events') return
    if (path.startsWith('/api/assets/'))
      return route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg"/>',
      })
    return route.fulfill({ json: [] })
  })
})

test('closing a deep-linked drawer focuses the sticker beyond the initial scroll area', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const ids = Array.from({ length: 24 }, (_, i) => String(i))
  const sets = ids.map((id) => stickerSet('set-' + id, [id]))
  await page.route(api + '/stickers', (route) =>
    route.fulfill({ json: ids.map((id) => sticker(id)) }),
  )
  await page.route(api + '/sets', (route) => route.fulfill({ json: sets }))
  const last = ids.at(-1)!
  await page.goto('/#/library?sticker=' + last)
  await expect(page.getByRole('complementary')).toBeFocused()
  const tile = page.locator(`button[data-sticker="${last}"]`)
  await expect(tile).toBeAttached()
  await expect(tile).not.toBeInViewport()
  await page.keyboard.press('Escape')
  await expect(tile).toBeFocused()
  await expect(tile).toBeInViewport()
})

test('removing one of two direct picks keeps focus in the remaining group', async ({ page }) => {
  const stickers = [sticker('first'), sticker('second')]
  let picks = stickers.map(({ id }) => id)
  let release = () => {}
  const waiting = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(api + '/stickers', (route) => route.fulfill({ json: stickers }))
  await page.route(api + '/collections/sticker', (route) => {
    picks = picks.filter((id) => id !== route.request().postDataJSON().stickerId)
    return route.fulfill({ json: {} })
  })
  await page.route(api + '/scope', (route) =>
    route.fulfill({ json: [{ collectionId: 'album', stickerIds: picks }] }),
  )
  await page.route(api + '/collections', async (route) => {
    if (picks.length === 1) await waiting
    const album = collection('album', {
      overrides: picks.map((stickerId) => ({ stickerId, mode: 'include' })),
    })
    return route.fulfill({ json: [album] })
  })
  await page.goto('/#/collections?collection=album')
  const group = page.getByRole('group', { name: 'Independent stickers', exact: true })
  await group.getByRole('button', { name: /^Remove first/ }).click()
  // Let the new membership render before the second refresh finishes the mutation.
  await expect(group.getByRole('listitem')).toHaveCount(1)
  release()
  await expect(group.getByRole('heading')).toBeFocused()
})
