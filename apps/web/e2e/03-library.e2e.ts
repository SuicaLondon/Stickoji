import { api, expect, settle, stickers, test } from './test'

test('manual tags survive reanalysis and the history keeps both revisions', async ({ page }) => {
  await page.goto('/#/library')
  await page.getByRole('button', { name: /ごろごろ/ }).click()
  const inspector = page.getByRole('complementary')

  // Manual tags keep the operator's own language.
  await inspector.getByLabel('Add a tag').fill('耍廢')
  await inspector.getByLabel('Add a tag').press('Enter')
  await inspector.getByRole('button', { name: 'Save tags' }).click()
  await expect(inspector.getByText('Tags saved')).toBeVisible()

  const reanalyze = inspector.getByRole('button', { name: 'Reanalyze…' })
  await expect(reanalyze).toBeEnabled()

  const collections = await (await page.request.get(`${api}/collections`)).json()
  const [set] = (await (await page.request.get(`${api}/sets`)).json()).filter(
    (item: { name: string }) => item.name === 'Cats',
  )
  const assignment = {
    collectionId: collections.find((item: { name: string }) => item.name === 'Analysis review').id,
    setId: set.id,
  }
  expect(
    (
      await page.request.post(`${api}/collections/set`, { data: { ...assignment, follow: true } })
    ).ok(),
  ).toBe(true)
  await page.reload()
  const dialog = page.getByRole('dialog', { name: 'Request a paid reanalysis?' })
  await reanalyze.click()
  await expect(dialog).toContainText('$0.005000')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  await reanalyze.click()
  const confirmation = page.waitForRequest('**/api/analysis/confirm')
  await dialog.getByRole('button', { name: 'Reanalyze' }).click()
  const body = (await confirmation).postDataJSON()
  expect(body.reanalyze).toBe(true)
  expect(body.revisionIds[body.id]).toBeTruthy()
  // A fast worker may have finished before the confirmation response renders.
  await expect(inspector.getByRole('link', { name: 'Review proposal' })).toBeVisible()
  await settle(page)

  // The reanalysis waits for review while search keeps the current version. It found nothing
  // new, and publishing it anyway records it as a new revision.
  await expect(inspector.getByText(/^A new analysis is waiting for review/)).toBeVisible()
  await inspector.getByRole('link', { name: 'Review proposal' }).click()
  const review = page.getByRole('dialog', { name: 'Review analysis' })
  await expect(review).toContainText('The proposal matches the current version in every field.')
  await expect(review.getByRole('button', { name: 'Keep current version' })).toBeVisible()
  await review.getByRole('button', { name: 'Publish proposal' }).click()
  await expect(review).toContainText('You chose the whole proposal.')
  await expect(review.getByText('Embedded.')).toBeVisible()
  await expect(review).toContainText('now uses the new version.')
  await review.getByRole('button', { name: 'Close' }).last().click()
  await expect(review).toBeHidden()

  const history = inspector.getByRole('list').filter({ hasText: 'Revision 1' })
  await expect(history.getByText('Revision 2')).toBeVisible()
  await expect(history.locator('li').first()).toContainText('Active')
  await expect(history.locator('li').nth(1)).not.toContainText('Active')
  await history.getByText('Revision 2').click()
  await expect(history.getByText('text-embedding-3-small').first()).toBeVisible()
  await expect(inspector.getByRole('button', { name: 'Remove tag 耍廢' })).toBeVisible()
  expect(
    (
      await page.request.post(`${api}/collections/set`, { data: { ...assignment, follow: false } })
    ).ok(),
  ).toBe(true)
})

test('selection, data and queue survive a page refresh', async ({ page }) => {
  const cat = (await stickers(page)).find((sticker) => sticker.manual_tags.includes('耍廢'))!
  await page.goto(`/#/library?sticker=${cat.id}`)
  await page.reload()
  const inspector = page.getByRole('complementary')
  await expect(inspector.getByRole('button', { name: 'Remove tag 耍廢' })).toBeVisible()
  await expect(inspector.getByText('Revision 2')).toBeVisible()
  await page.goto('/#/queue')
  await page.reload()
  await expect(page.getByRole('button', { name: /Completed \d+/ })).toBeVisible()
  await expect(page.getByRole('row')).not.toHaveCount(1)
})

test('the library filter matches lettering, descriptions and manual tags', async ({ page }) => {
  await page.goto('/#/library')
  const filter = page.getByPlaceholder('Filter by lettering, description or tag')
  // No collection exists yet, so every sticker is on the loose page.
  const tiles = page.getByRole('region', { name: 'Not in a collection' }).getByRole('listitem')
  await filter.fill('耍廢')
  await expect(tiles).toHaveCount(1)
  await filter.fill('PENGUIN')
  await expect(tiles).toHaveCount(1)
  await filter.fill('nothing-matches-this')
  await expect(page.getByText('No stickers match these filters.')).toBeVisible()
})

test('failed history can be retried without hiding cached revisions', async ({ page }) => {
  const sticker = (await stickers(page)).find((item) => item.active_revision !== null)!
  const history = '**/api/stickers/history'
  const failHistory = () =>
    page.route(history, (route) => route.fulfill({ status: 500, json: { error: 'failure' } }))
  await failHistory()
  await page.goto(`/#/library?sticker=${sticker.id}`)
  const inspector = page.getByRole('complementary')
  const alert = inspector.getByRole('alert')
  await expect(alert).toContainText('The API failed')
  await expect(inspector.getByText('This sticker has no analysis yet.')).toHaveCount(0)

  await page.unroute(history)
  await alert.getByRole('button', { name: 'Retry' }).click()
  await expect(inspector.getByText('Revision 1')).toBeVisible()
  await expect(alert).toHaveCount(0)

  // Reopening the inspector refetches the revisions already in the query cache.
  await inspector.getByRole('button', { name: 'Close' }).click()
  await expect(inspector).toHaveCount(0)
  await failHistory()
  await page.goto(`/#/library?sticker=${sticker.id}`)
  await expect(alert).toContainText('The API failed')
  await expect(inspector.getByText('Revision 1')).toBeVisible()
  await expect(inspector.getByText('Original lettering').first()).toBeVisible()
})
