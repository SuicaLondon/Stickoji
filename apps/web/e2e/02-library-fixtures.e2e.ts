import { api, expect, seedCatalog, settle, stickers, test } from './test'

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

  await page.goto('/#/library')
  await page.getByRole('button', { name: /Needs analysis/ }).click()
  const tiles = page.getByRole('region', { name: 'Not in a collection' }).getByRole('listitem')
  await expect(tiles).toHaveCount(4)

  // Animated previews: WebM plays as video, TGS through the Lottie player, GIF as an image.
  const all = await stickers(page)
  const byFormat = (format: string) => all.find((sticker) => sticker.format === format)!
  await page.getByRole('button', { name: byFormat('webm').digest.slice(0, 6) }).hover()
  await expect(page.locator('main video').first()).toBeVisible()
  await page.getByRole('button', { name: byFormat('tgs').digest.slice(0, 6) }).hover()
  await expect(page.locator('main svg[preserveAspectRatio]').first()).toBeVisible()

  await page.getByRole('button', { name: byFormat('gif').digest.slice(0, 6) }).click()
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
