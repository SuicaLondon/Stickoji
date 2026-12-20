import { api, expect, test } from './test'

test('a refresh starts one membership read without waiting for the collection list', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-12-01T00:00:00Z'))
  const ids = ['alpha', 'beta', 'gamma']
  const collections = ids.map((id) => ({ id, name: id, sets: [], overrides: [] }))
  const scopes = ids.map((collectionId) => ({ collectionId, stickerIds: [] }))
  let release = () => {}
  const waiting = new Promise<void>((resolve) => {
    release = resolve
  })
  const requests: string[] = []
  await page.route(api + '/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    requests.push(path)
    if (path === '/api/auth/session')
      return route.fulfill({
        json: { mode: 'telegram', account: { userId: '456', role: 'admin' } },
        headers: { 'cache-control': 'no-store' },
      })
    if (path === '/api/jobs/events') return
    if (path === '/api/jobs/sync' || path === '/api/stickers/sync')
      return route.fulfill({ json: { cursor: '1', reset: true, items: [] } })
    if (path === '/api/collections') {
      await waiting
      return route.fulfill({ json: collections })
    }
    if (path === '/api/scope') return route.fulfill({ json: scopes })
    return route.fulfill({ json: [] })
  })
  await page.goto('/#/collections?collection=alpha')
  await expect.poll(() => requests).toContain('/api/collections')
  await expect.poll(() => requests).toContain('/api/scope')
  release()
  await expect(page.getByRole('heading', { name: 'alpha', exact: true })).toBeVisible()
  await expect.poll(() => requests).toContain('/api/characters')
  expect(requests.filter((path) => path === '/api/collections')).toHaveLength(1)
  expect(requests.filter((path) => path === '/api/sets')).toHaveLength(1)
  expect(requests.filter((path) => path === '/api/auth/session')).toHaveLength(1)
  expect(requests.filter((path) => path === '/api/scope')).toHaveLength(1)

  // A different tab can edit the collection before the very next click.
  collections[0].name = 'Updated album'
  await page.getByRole('button', { name: 'Add stickers' }).click()
  await expect(page.getByRole('dialog')).toHaveAccessibleName('Add stickers to “Updated album”')
  await expect.poll(() => requests.filter((path) => path === '/api/scope')).toHaveLength(2)
})
