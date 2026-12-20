import type { Page } from '@playwright/test'
import { api, expect, settle, test } from './test'

// The e2e API answers Telegram requests with synthetic sets (apps/api/src/testing). Flaky fails its first preview and its first full download,
// and Emoji is a custom emoji set. Unknown names are missing sets.
const link = (name: string) => `https://t.me/addstickers/e2e_${name}_by_stickoji_bot`

type StickerSet = { id: string; name: string; stickers: string[] }
type Collection = { id: string; name: string; sets: string[] }

const sets = async (page: Page, name: string) =>
  ((await (await page.request.get(`${api}/sets`)).json()) as StickerSet[]).filter(
    (set) => set.name === name,
  )

async function previewLink(page: Page, value: string) {
  await page.getByLabel('Share link').fill(value)
  await page.getByRole('button', { name: 'Preview set' }).click()
}

test('previews a Telegram set, imports it and adds it to a collection', async ({ page }) => {
  const created = await page.request.post(`${api}/collections`, {
    data: { name: 'Telegram picks' },
  })
  const collection = (await created.json()) as Collection
  await page.goto('/#/import')
  await previewLink(page, link('garden'))

  const preview = page.getByRole('region', { name: 'Garden Friends', exact: true })
  await expect(preview.getByText('5 stickers', { exact: true })).toBeVisible()
  const samples = preview.getByRole('list', { name: 'Samples from Garden Friends' })
  await expect(samples.getByRole('img')).toHaveCount(3)
  await expect
    .poll(() =>
      samples
        .getByRole('img')
        .evaluateAll((images) =>
          images.every((img) => img instanceof HTMLImageElement && img.naturalWidth > 0),
        ),
    )
    .toBe(true)
  await expect(samples.getByText('+2 more')).toBeVisible()
  await expect(
    preview.getByText(/^Importing saves the set without starting analysis/),
  ).toBeVisible()
  expect(await sets(page, 'Garden Friends')).toEqual([])

  await preview.getByRole('button', { name: 'Import 5 stickers' }).click()
  const receipt = page.getByRole('region', { name: 'Imported “Garden Friends”' })
  // The import and the analysis after it are separate steps. Nothing was queued, so the import is
  // complete and no job list waits on the queue.
  const steps = receipt.getByRole('list', { name: 'Import progress' })
  await expect(steps).toContainText('Stickers saved: 5.')
  await expect(steps).toContainText('Analysis jobs queued during import: 0.')
  await expect(steps.getByRole('list', { name: /^Analysis jobs/ })).toHaveCount(0)
  await expect(steps.getByText('Updates every few seconds while work is pending.')).toHaveCount(0)
  await expect(receipt.getByRole('button', { name: 'Start analysis Garden Friends' })).toBeEnabled()
  await expect(receipt.getByRole('heading', { level: 2 })).toBeFocused()
  await expect(
    receipt.getByText('Following the set adds the stickers imported from it to the collection.'),
  ).toBeVisible()

  const pick = receipt
    .getByRole('group', { name: 'Add to collection' })
    .getByRole('button', { name: 'Telegram picks' })
  await expect(pick).toHaveAttribute('aria-pressed', 'false')
  // Hold the change so a second click lands while it is pending.
  let follows = 0
  await page.route('**/api/collections/set', async (route) => {
    follows += 1
    await new Promise((resolve) => setTimeout(resolve, 1000))
    await route.continue()
  })
  await pick.click()
  await expect(pick).toHaveAttribute('aria-busy', 'true')
  await pick.click({ force: true })
  await expect(pick).toHaveAttribute('aria-pressed', 'true')
  await expect(pick).not.toHaveAttribute('aria-busy', 'true')
  expect(follows).toBe(1)
  await page.unroute('**/api/collections/set')

  const [garden] = await sets(page, 'Garden Friends')
  expect(garden?.stickers).toHaveLength(5)
  const collections = (await (await page.request.get(`${api}/collections`)).json()) as Collection[]
  expect(collections.find(({ id }) => id === collection.id)?.sets).toEqual([garden?.id])
  const jobs = (await (await page.request.get(`${api}/jobs`)).json()) as { sticker_id: string }[]
  expect(jobs.filter((job) => garden?.stickers.includes(job.sticker_id))).toEqual([])

  // The library files the set under its collection.
  await receipt.getByRole('button', { name: 'Open library' }).click()
  const tiles = page
    .getByRole('region', { name: 'Telegram picks' })
    .getByRole('list', { name: 'Garden Friends' })
    .getByRole('listitem')
  await expect(tiles).toHaveCount(5)
  await page.getByRole('button', { name: /^Needs analysis/ }).click()
  await expect(page.getByRole('list', { name: 'Garden Friends' })).toHaveCount(1)
  await page.getByRole('button', { name: /^All/ }).click()
  await tiles.first().getByRole('button').click()
  const inspector = page.getByRole('complementary')
  const start = (name: string) => page.getByRole('button', { name: 'Start analysis ' + name })
  await expect(inspector.getByRole('button', { name: /^Start analysis/ })).toBeEnabled()
  await page.goto(`/#/collections?collection=${collection.id}`)
  const group = page.getByRole('group', { name: 'Garden Friends', exact: true })
  await expect(group).toContainText('Following')
  await expect(group).toContainText('5 not analyzed')
  for (const name of ['Garden Friends', 'Telegram picks']) await expect(start(name)).toBeEnabled()
})

test('reuses a set that is already in the library', async ({ page }) => {
  await page.goto('/#/import?source=telegram')
  const field = page.getByLabel('Share link')
  await previewLink(page, 't.me/addstickers/e2e_garden_by_stickoji_bot/')
  const preview = page.getByRole('region', { name: 'Garden Friends', exact: true })
  await expect(
    preview.getByText(
      'This set is already in your library. Using it skips import and queues no analysis.',
    ),
  ).toBeVisible()
  await expect(preview.getByRole('list', { name: /^Samples/ }).getByRole('img')).toHaveCount(3)

  // Starting over clears the preview and returns to the link.
  await preview.getByRole('button', { name: 'Start over' }).click()
  await expect(preview).toBeHidden()
  await expect(field).toBeFocused()
  await expect(field).toHaveValue('')

  await previewLink(page, link('garden'))
  await preview.getByRole('button', { name: 'Use saved set' }).click()
  const receipt = page.getByRole('region', { name: '“Garden Friends” is already in your library' })
  await expect(receipt.getByText('It has 5 stickers. No stickers were added.')).toBeVisible()
  const steps = receipt.getByRole('list', { name: 'Import progress' })
  await expect(steps).toContainText('Analysis jobs queued during import: 0.')
  await expect(steps).toContainText('Using a saved set queues no new analysis.')
  await expect(receipt.getByRole('button', { name: /^Start analysis/ })).toBeEnabled()
  await expect(receipt.getByRole('button', { name: 'Telegram picks' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  expect(await sets(page, 'Garden Friends')).toHaveLength(1)

  await receipt.getByRole('button', { name: 'Import another set' }).click()
  await expect(field).toBeFocused()
  await expect(field).toHaveValue('')
})

test('explains links that cannot be imported', async ({ page }) => {
  await page.goto('/#/import?source=telegram')
  const alert = page.getByRole('alert')
  await previewLink(page, 'https://example.com/addstickers/e2e_garden_by_stickoji_bot')
  await expect(alert).toHaveText(
    'Enter a Telegram sticker set link, such as https://t.me/addstickers/NAME.',
  )
  // Editing the link clears the error about the previous one.
  await page.getByLabel('Share link').fill(link('missing'))
  await expect(alert).toBeHidden()
  await page.getByRole('button', { name: 'Preview set' }).click()
  await expect(alert).toHaveText('Telegram has no sticker set with this name. Check the link.')
  await previewLink(page, link('emoji'))
  await expect(alert).toHaveText(/^This set cannot be imported/)
})

test('retries a failed preview and a failed download on the same preview', async ({ page }) => {
  await page.goto('/#/import?source=telegram')
  await previewLink(page, link('flaky'))
  await expect(page.getByRole('alert')).toHaveText(
    'Telegram could not provide the sticker set. Try again.',
  )
  await page.getByRole('button', { name: 'Preview set' }).click()
  const preview = page.getByRole('region', { name: 'Flaky Weather' })
  await expect(preview.getByText('4 stickers', { exact: true })).toBeVisible()

  // Hold each confirmation for a second so its progress can be checked.
  await page.route('**/api/imports/telegram/confirm', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000))
    await route.continue()
  })
  const confirm = preview.getByRole('button', { name: 'Import 4 stickers' })
  const progress = preview.getByRole('list', { name: 'Import progress' })
  const bar = progress.getByRole('progressbar', { name: 'Importing “Flaky Weather”' })
  await confirm.click()
  // The preview and its samples stay while the progress replaces the analysis note. The API
  // reports no download count, so the bar shows none.
  await expect(bar).toBeVisible()
  await expect(bar).not.toHaveAttribute('aria-valuenow')
  await expect(progress).toContainText('Checking 4 stickers…')
  await expect(progress).toContainText('You can start analysis after import.')
  await expect(preview.getByRole('list', { name: 'Samples from Flaky Weather' })).toBeVisible()
  await expect(preview.getByRole('alert')).toHaveText(
    'Some stickers could not be downloaded from Telegram, so nothing was imported. Try again.',
  )
  await expect(progress).toHaveCount(0)
  await expect(
    preview.getByText(/^Importing saves the set without starting analysis/),
  ).toBeVisible()
  await expect(confirm).toBeFocused()
  expect(await sets(page, 'Flaky Weather')).toEqual([])

  // The retry shows the same progress, then the receipt.
  await confirm.click()
  await expect(bar).toBeVisible()
  const receipt = page.getByRole('region', { name: 'Imported “Flaky Weather”' })
  await expect(receipt.getByRole('list', { name: 'Import progress' })).toContainText(
    'Stickers saved: 4.',
  )
  await expect(receipt.getByRole('button', { name: /^Start analysis/ })).toBeEnabled()
  await page.unroute('**/api/imports/telegram/confirm')
  const [flaky] = await sets(page, 'Flaky Weather')
  expect(flaky?.stickers).toHaveLength(4)
})

test('an unassigned set queues its eligible stickers only after cost confirmation', async ({
  page,
}) => {
  // With the monthly budget spent, the new jobs pause, so the receipt has work to retry.
  const settings = (await (await page.request.get(`${api}/settings`)).json()) as { budget: number }
  await page.request.post(`${api}/settings`, { data: { budget: 0 } })
  try {
    await importCleared(page)
  } finally {
    await page.request.post(`${api}/settings`, { data: { budget: settings.budget } })
  }
  // Restoring the budget lets the paused jobs run.
  const [cleared] = await sets(page, 'Cleared Pals')
  await expect
    .poll(async () =>
      (await settle(page))
        .filter((job) => cleared?.stickers.includes(job.sticker_id))
        .map((job) => job.state),
    )
    .toEqual(['completed', 'completed'])
})

async function importCleared(page: Page) {
  await page.goto('/#/import?source=telegram')
  await previewLink(page, 'tg://addstickers?set=e2e_cleared_by_stickoji_bot')
  const preview = page.getByRole('region', { name: 'Cleared Pals' })
  await expect(
    preview.getByText(
      'Importing saves the set without starting analysis. You can review the cost after import.',
    ),
  ).toBeVisible()

  // Hold the confirmation so a second click lands while it is pending.
  let confirms = 0
  await page.route('**/api/imports/telegram/confirm', async (route) => {
    confirms += 1
    await new Promise((resolve) => setTimeout(resolve, 1000))
    await route.continue()
  })
  await preview.getByRole('button', { name: 'Import 2 stickers' }).click()
  const pending = preview.getByRole('button', { name: 'Importing…' })
  await expect(pending).toHaveAttribute('aria-busy', 'true')
  // The import runs as one step, and analysis waits for it as the next.
  const progress = preview.getByRole('list', { name: 'Import progress' })
  await expect(
    progress.getByRole('progressbar', { name: 'Importing “Cleared Pals”' }),
  ).toBeVisible()
  await expect(progress).toContainText('Checking 2 stickers…')
  await expect(progress).toContainText('You can start analysis after import.')
  // The link holds still while its set is imported.
  await expect(page.getByLabel('Share link')).not.toBeEditable()
  await pending.click({ force: true })
  // The receipt reports the jobs actually queued.
  const receipt = page.getByRole('region', { name: 'Imported “Cleared Pals”' })
  const steps = receipt.getByRole('list', { name: 'Import progress' })
  await expect(steps).toContainText('Stickers saved: 2.')
  await expect(steps).toContainText('Analysis jobs queued during import: 0.')
  await expect(receipt.getByText(/cannot be analyzed/)).toHaveCount(0)
  expect(confirms).toBe(1)

  // Analysis can start without assigning a collection.
  const start = receipt.getByRole('button', { name: 'Start analysis Cleared Pals' })
  const dialog = page.getByRole('dialog', { name: 'Analyze “Cleared Pals”?' })
  const follow = receipt.getByRole('button', { name: 'Telegram picks' })
  await expect(follow).toHaveAttribute('aria-pressed', 'false')
  await expect(start).not.toHaveAttribute('aria-disabled')
  await start.click()
  await expect(dialog).toContainText(
    '2 stickers will join the analysis queue. Estimated cost up to $0.01.',
  )
  await dialog.getByRole('button', { name: 'Queue analysis' }).click()
  await expect(receipt.getByText('2 analyses queued.')).toBeVisible()
  // The jobs are open, so the set cannot be queued a second time.
  await expect(start).toHaveAttribute('aria-disabled', 'true')

  await follow.click()
  await expect(follow).toHaveAttribute('aria-pressed', 'true')
  // Each sticker's job shows as the queue shows it, with the queue's retry action.
  const jobs = steps
    .getByRole('list', { name: 'Analysis jobs for “Cleared Pals”' })
    .getByRole('listitem')
  await expect(jobs).toHaveCount(2)
  await expect(jobs.filter({ hasText: 'Paused' })).toHaveCount(2)
  await expect(steps).toContainText('Paused 2')
  await expect(jobs.first()).toContainText('Monthly AI budget exhausted.')
  const retried = page.waitForResponse('**/api/jobs/retry')
  await jobs.first().getByRole('button', { name: 'Retry' }).click()
  expect((await retried).ok()).toBe(true)
  await expect(receipt.getByRole('alert')).toHaveCount(0)
  await expect(receipt.getByRole('button', { name: 'Open queue' })).toBeVisible()
}

test('explains a missing Bot Token (mocked API response)', async ({ page }) => {
  await page.route('**/api/imports/telegram/preview', (route) =>
    route.fulfill({ status: 503, json: { error: 'Telegram import is not configured.' } }),
  )
  await page.goto('/#/import?source=telegram')
  await previewLink(page, link('garden'))
  await expect(page.getByRole('alert')).toHaveText(
    'Telegram import is not configured. Set TELEGRAM_BOT_TOKEN in the root .env file, then restart the API.',
  )
})

// Garden and Cleared are saved by now, so confirming either one only reuses it.
test('changing the link discards its preview', async ({ page }) => {
  await page.goto('/#/import?source=telegram')
  const field = page.getByLabel('Share link')
  const previewButton = page.getByRole('button', { name: 'Preview set' })
  const garden = page.getByRole('region', { name: 'Garden Friends', exact: true })
  await previewLink(page, link('garden'))
  await expect(garden.getByRole('button', { name: 'Use saved set' })).toBeVisible()

  // Spaces around the link change nothing.
  await field.fill(`  ${link('garden')}  `)
  await expect(garden).toBeVisible()

  // Clearing the link discards the preview.
  await field.fill('')
  await expect(garden).toBeHidden()
  await expect(previewButton).toBeDisabled()

  // So does another link, and returning to the first one needs a new preview.
  await previewLink(page, link('garden'))
  await expect(garden).toBeVisible()
  await field.fill(link('cleared'))
  await expect(garden).toBeHidden()
  await field.fill(link('garden'))
  await expect(garden).toBeHidden()
  await expect(page.getByRole('button', { name: 'Use saved set' })).toHaveCount(0)

  // Only the preview of the link on screen can be confirmed.
  await field.fill(link('cleared'))
  const previewed = page.waitForResponse('**/api/imports/telegram/preview')
  await previewButton.click()
  const { id } = (await (await previewed).json()) as { id: string }
  const confirmed = page.waitForRequest('**/api/imports/telegram/confirm')
  await page
    .getByRole('region', { name: 'Cleared Pals' })
    .getByRole('button', { name: 'Use saved set' })
    .click()
  expect((await confirmed).postDataJSON()).toEqual({ id })
  const reused = page.getByRole('region', { name: '“Cleared Pals” is already in your library' })
  const steps = reused.getByRole('list', { name: 'Import progress' })
  await expect(steps).toContainText('Analysis jobs queued during import: 0.')
  // Its stickers' earlier jobs still show, so reusing a set shows where its analysis stands.
  await expect(steps).toContainText('Completed 2')
  await expect(
    steps
      .getByRole('list', { name: 'Analysis jobs for “Cleared Pals”' })
      .getByRole('listitem')
      .filter({ hasText: 'Completed' }),
  ).toHaveCount(2)
})

test('ignores a preview that answers after its link changed', async ({ page }) => {
  await page.goto('/#/import?source=telegram')
  const field = page.getByLabel('Share link')
  // Hold the first preview until the link has changed.
  let release = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    '**/api/imports/telegram/preview',
    async (route) => {
      await held
      await route.continue()
    },
    { times: 1 },
  )
  const stale = page.waitForResponse('**/api/imports/telegram/preview')
  await previewLink(page, link('garden'))
  await expect(page.getByRole('button', { name: 'Previewing…' })).toHaveAttribute(
    'aria-busy',
    'true',
  )

  // The pending preview no longer applies, so the new link can be previewed straight away.
  await field.fill(link('cleared'))
  const previewButton = page.getByRole('button', { name: 'Preview set' })
  await expect(previewButton).toBeEnabled()
  await expect(previewButton).not.toHaveAttribute('aria-busy', 'true')
  await expect(page.getByText('Asking Telegram for the set and downloading samples…')).toHaveCount(
    0,
  )

  // The first link's answer arrives afterwards and is ignored.
  release()
  await (await stale).finished()
  await previewButton.click()
  await expect(page.getByRole('region', { name: 'Cleared Pals' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Garden Friends', exact: true })).toHaveCount(0)
  await expect(field).toHaveValue(link('cleared'))
})
