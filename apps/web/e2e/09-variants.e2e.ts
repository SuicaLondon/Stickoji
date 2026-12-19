import { api, expect, seedCatalog, stickers, test } from './test'

test('edits a costume, assigns it to a sticker and removes it without dropping the character', async ({
  page,
}) => {
  let library = await stickers(page)
  if (!library.length) {
    await seedCatalog(page, 'cats')
    library = await stickers(page)
  }
  const sticker = library[0]
  const response = await page.request.post(api + '/characters', {
    data: { name: 'Variant test bird' },
  })
  const { id } = await response.json()
  const bind = await page.request.post(api + '/characters/stickers', {
    data: { characterId: id, mode: 'include', stickerIds: [sticker.id] },
  })
  expect(bind.ok()).toBe(true)
  const profile = '/#/characters?character=' + id
  await page.goto(profile)
  await page.getByRole('button', { name: 'New variant' }).click()
  await page.locator('input[name=name]').fill('Tabby suit')
  await page.locator('input[name=aliases]').fill('Ginger, Striped')
  await page.locator('textarea[name=visualFeatures]').fill('Striped yellow hood')
  await page.getByRole('checkbox', { name: /Costume/ }).check()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Tabby suit' })).toBeVisible()
  await page.goto('/#/library?sticker=' + sticker.id)
  const selector = page.getByRole('combobox', { name: 'Character variant', exact: true })
  await selector.selectOption({ label: 'Tabby suit' })
  await expect
    .poll(async () => {
      const rows = await (await page.request.get(api + '/characters/bindings')).json()
      return rows.find((b: { characterId: string }) => b.characterId === id)?.variantId
    })
    .toBeTruthy()
  await page.reload()
  await expect(selector.locator('option:checked')).toHaveText('Tabby suit')
  await page.goto(profile)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.locator('input[name=name]').fill('Tiger suit')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Tiger suit' })).toBeVisible()
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByRole('button', { name: 'Delete variant' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete variant' }).click()
  await expect(page.getByRole('heading', { name: 'Tiger suit' })).toHaveCount(0)
  await page.goto('/#/library?sticker=' + sticker.id)
  await expect(
    page.getByRole('link', { name: 'Variant test bird', exact: true }).first(),
  ).toBeVisible()
  await expect(selector).toHaveCount(0)
})
