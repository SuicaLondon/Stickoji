import type { Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { api, decideReviews, expect, settle, stickers, test } from './test'

// The admin review of analyses, on the library the earlier specs left behind. Every test works
// on the cat. Its simulated reanalysis returns the original lettering, so once a correction is
// published, the next proposal differs from the current version.
test.describe.configure({ mode: 'serial' })

const catDigest = createHash('sha256')
  .update(readFileSync(join(import.meta.dirname, 'fixtures', 'cat.png')))
  .digest('hex')
const code = catDigest.slice(0, 6)

type Revision = { id: string; active: boolean; data: Record<string, unknown> }

async function theCat(page: Page) {
  return (await stickers(page)).find((sticker) => sticker.digest === catDigest)!
}

async function historyOf(page: Page, id: string): Promise<Revision[]> {
  return (await page.request.post(`${api}/stickers/history`, { data: { id } })).json()
}

// The stickers whose history the page requests from now on.
function historyRequests(page: Page) {
  const ids: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/api/stickers/history')) ids.push(request.postDataJSON().id)
  })
  return ids
}

// Every sticker some collection lists, as the API decides.
async function collected(page: Page) {
  const collections: { id: string }[] = await (await page.request.get(`${api}/collections`)).json()
  if (collections.length === 0) return new Set<string>()
  const scope: { stickerIds: string[] } = await (
    await page.request.post(`${api}/scope`, {
      data: { collections: collections.map((collection) => collection.id) },
    })
  ).json()
  return new Set(scope.stickerIds)
}

// An analyzed sticker other than the cat with no job in progress or waiting for review, so its
// tests leave the cat's history alone.
async function another(page: Page) {
  const jobs: { sticker_id: string; state: string }[] = await (
    await page.request.get(`${api}/jobs`)
  ).json()
  const busy = new Set(jobs.filter((job) => job.state !== 'completed').map((job) => job.sticker_id))
  const sticker = (await stickers(page)).find(
    (item) => item.active_revision !== null && item.digest !== catDigest && !busy.has(item.id),
  )
  expect(sticker, 'another analyzed sticker').toBeDefined()
  return sticker!
}

// A proposal identical to the current version: a reanalysis is published, then requested again.
// The simulated provider answers the same both times.
async function identicalProposal(page: Page, id: string) {
  await reanalyze(page, id)
  expect(await decideReviews(page, 'accept')).toBe(1)
  await settle(page)
  await reanalyze(page, id)
}

// A keywords-only correction saved as a proposal, which publishes at once with the current
// embedding.
async function keywordProposal(page: Page, id: string, term: string) {
  const sticker = (await stickers(page)).find((item) => item.id === id)!
  const saved = await page.request.post(`${api}/stickers/reviews/edit`, {
    data: {
      stickerId: id,
      baseRevisionId: sticker.active_revision,
      edits: { keywords: { en: [term], 'zh-TW': [], 'zh-CN': [], ja: [] } },
    },
  })
  expect(saved.ok()).toBe(true)
}

// A new collection for one test, listing the sticker when asked.
async function collection(page: Page, name: string, stickerId?: string) {
  const created = await page.request.post(`${api}/collections`, { data: { name } })
  expect(created.ok()).toBe(true)
  const { id } = await created.json()
  if (stickerId !== undefined) {
    const listed = await page.request.post(`${api}/collections/sticker`, {
      data: { collectionId: id, stickerId, mode: 'include' },
    })
    expect(listed.ok()).toBe(true)
  }
  return id as string
}

const unavailable = { status: 503, contentType: 'application/json', body: '{"error":"Down."}' }

async function holdJobSnapshot(page: Page) {
  const jobs = await page.request.get(`${api}/jobs`)
  expect(jobs.ok()).toBe(true)
  // Resume from the earliest cursor so the first live read sees every intervening change.
  const json = { cursor: '1', reset: true, items: await jobs.json() }
  let held = true
  await page.route('**/api/jobs/sync', (route) => {
    if (held) return route.fulfill({ json })
    return route.continue()
  })
  return () => {
    held = false
  }
}

// A reanalysis as the inspector's confirmation sends it, on the simulated provider.
async function reanalyze(page: Page, id: string) {
  const scope = { type: 'sticker', id, reanalyze: true }
  const quote = await (await page.request.post(`${api}/analysis/preview`, { data: scope })).json()
  const confirmed = await page.request.post(`${api}/analysis/confirm`, {
    data: { ...scope, stickerIds: quote.stickerIds, revisionIds: quote.revisionIds },
  })
  expect(confirmed.ok()).toBe(true)
  await settle(page)
}

test('a correction is saved as a proposal and published only once approved', async ({ page }) => {
  const cat = await theCat(page)
  // Earlier specs can leave the cat with a character its reanalysis no longer finds. Publishing
  // one reanalysis first means later proposals differ only where an admin corrected.
  await reanalyze(page, cat.id)
  expect(await decideReviews(page, 'accept')).toBeGreaterThan(0)
  await settle(page)
  const before = await historyOf(page, cat.id)
  await page.goto(`/#/library?sticker=${cat.id}`)
  const inspector = page.getByRole('complementary')
  await inspector.getByRole('link', { name: 'Correct analysis' }).click()
  const sheet = page.getByRole('dialog', { name: 'Correct analysis' })
  await expect(sheet).toContainText('No proposal is waiting for review.')
  const save = sheet.getByRole('button', { name: 'Save as proposal' })
  await expect(save).toBeDisabled()

  const fields = sheet.getByRole('region', { name: 'Generated fields' })
  const lettering = fields.getByRole('group', { name: 'Original lettering' })
  await lettering.getByRole('button', { name: 'Correct Original lettering' }).click()
  const typed = lettering.getByRole('textbox', { name: 'Your correction to Original lettering' })
  await expect(typed).toBeFocused()
  await typed.fill('ごろごろ〜\nにゃー')
  const description = fields.getByRole('group', { name: 'Description' })
  await description.getByRole('button', { name: 'Correct Description' }).click()
  const written = description.getByRole('textbox', { name: 'Your correction to Description' })
  // A blank description is refused before anything is sent.
  await written.fill(' ')
  await expect(description).toContainText('Write a description.')
  await expect(save).toBeDisabled()
  await written.fill('A yellow cat stretches out for a nap.')
  await sheet.getByRole('button', { name: 'Preview result' }).click()
  await expect(sheet).toContainText('Corrected: Original lettering and Description')
  await expect(sheet.getByRole('paragraph').filter({ hasText: 'にゃー' })).toBeVisible()

  // Saving creates a proposal and publishes nothing.
  await save.click()
  const review = page.getByRole('dialog', { name: 'Review analysis' })
  await expect(review).toContainText('Your corrections are saved as a proposal.')
  await expect(review).toContainText('Manual correction')
  expect(await historyOf(page, cat.id)).toEqual(before)
  await review.getByRole('button', { name: 'Decide later' }).click()
  await expect(review).toBeHidden()
  // The address follows a frame later and would replace the queue's.
  await expect(page).not.toHaveURL(/analysis=/)
  await expect(inspector.getByText(/^A new analysis is waiting for review/)).toBeVisible()

  // The queue opens the same review.
  await page.goto('/#/queue')
  await page
    .getByRole('row')
    .filter({ hasText: code })
    .getByRole('link', { name: 'Review', exact: true })
    .click()
  const changed = review.getByRole('region', { name: 'Changed' })
  await expect(changed.getByRole('group', { name: 'Original lettering' })).toContainText('にゃー')
  await review.getByRole('button', { name: 'Publish proposal' }).click()
  await expect(review).toContainText('You chose the whole proposal.')
  await expect(review.getByText('Embedded.')).toBeVisible()
  await review.getByRole('button', { name: 'Close' }).last().click()
  const after = await historyOf(page, cat.id)
  expect(after).toHaveLength(before.length + 1)
  expect(after[0]).toMatchObject({
    active: true,
    data: { text: 'ごろごろ〜\nにゃー', description: 'A yellow cat stretches out for a nap.' },
  })
})

test('a mixed edit keeps corrected lettering and an unchanged character', async ({ page }) => {
  const cat = await theCat(page)
  await page.goto(`/#/library?sticker=${cat.id}`)
  const inspector = page.getByRole('complementary')
  await inspector.getByRole('button', { name: 'Reanalyze…' }).click()
  await page
    .getByRole('dialog', { name: 'Request a paid reanalysis?' })
    .getByRole('button', { name: 'Reanalyze', exact: true })
    .click()
  // A fast worker may have finished before the confirmation response renders.
  await expect(inspector.getByRole('link', { name: 'Review proposal' })).toBeVisible()
  await settle(page)
  await inspector.getByRole('link', { name: 'Review proposal' }).click()
  const review = page.getByRole('dialog', { name: 'Review analysis' })
  const changed = review.getByRole('region', { name: 'Changed' })
  const characters = review
    .getByRole('region', { name: 'Same in both versions' })
    .getByRole('group', { name: 'Characters' })
  await expect(characters).toBeVisible()
  await expect(characters.getByRole('radio')).toHaveCount(0)

  // A click or the arrow keys choose a version of a field, and the legend follows.
  const description = changed.getByRole('group', { name: 'Description' })
  const useProposal = review.getByRole('button', { name: 'Use all from the proposal' })
  await expect(useProposal).toHaveAttribute('aria-pressed', 'true')
  await description.getByText('Current version', { exact: true }).click()
  await expect(description.getByRole('radio', { name: 'Current version' })).toBeChecked()
  await expect(useProposal).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('ArrowRight')
  await expect(description.getByRole('radio', { name: 'Proposal' })).toBeChecked()
  await expect(useProposal).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('ArrowLeft')
  await expect(description.getByRole('radio', { name: 'Current version' })).toBeChecked()
  await page.keyboard.press('ArrowRight')
  await expect(description.getByRole('radio', { name: 'Proposal' })).toBeChecked()

  // The lettering is corrected directly, starting from the version it had.
  const lettering = changed.getByRole('group', { name: 'Original lettering' })
  await lettering.getByRole('button', { name: 'Correct Original lettering' }).click()
  const typed = lettering.getByRole('textbox', { name: 'Your correction to Original lettering' })
  await expect(typed).toHaveValue('ごろごろ')
  await typed.fill('ごろごろ…')
  await expect(lettering.getByRole('radio', { name: 'Your correction' })).toBeChecked()
  await expect(review).toContainText('Publishing queues a paid embedding')
  await review.getByRole('button', { name: 'Preview result' }).click()
  await expect(review).toContainText('From the proposal: Description')
  await expect(review).toContainText('Corrected: Original lettering')

  const decision = page.waitForRequest('**/api/stickers/reviews/decide')
  const histories = historyRequests(page)
  await review.getByRole('button', { name: 'Publish combination' }).click()
  const body = (await decision).postDataJSON()
  expect(body).toMatchObject({ action: 'merge', fromCandidate: ['description'] })
  expect(body.edits).toEqual({ text: 'ごろごろ…' })
  await expect(review).toContainText('You built the result field by field.')
  await expect(review.getByText('Embedded.')).toBeVisible()
  await expect(review).toContainText('now uses the new version.')
  // Once the embedding publishes, the queue's sync refetches this sticker's history only.
  await expect.poll(() => histories.includes(cat.id)).toBe(true)
  expect(histories.filter((id) => id !== cat.id)).toEqual([])
  await review.getByRole('button', { name: 'Close' }).last().click()
  const [active] = await historyOf(page, cat.id)
  expect(active.data).toMatchObject({
    text: 'ごろごろ…',
    description: 'A smiling yellow cat lounging lazily.',
  })
})

test('a keywords-only correction publishes at once with the current embedding', async ({
  page,
}) => {
  const cat = await theCat(page)
  const before = await historyOf(page, cat.id)
  await page.goto(`/#/library?sticker=${cat.id}&analysis=review`)
  const sheet = page.getByRole('dialog', { name: 'Correct analysis' })
  const keywords = sheet.getByRole('group', { name: 'Search keywords' })
  await keywords.getByRole('button', { name: 'Correct Search keywords' }).click()
  await keywords
    .getByRole('textbox', { name: 'Your correction to Search keywords, English' })
    .fill('lazy cat\nnap')
  await keywords
    .getByRole('textbox', { name: 'Your correction to Search keywords, 繁體中文' })
    .fill('懶貓')
  await sheet.getByRole('button', { name: 'Save as proposal' }).click()
  const review = page.getByRole('dialog', { name: 'Review analysis' })
  await expect(review).toContainText(
    'Only the search keywords change, so publishing reuses the current embedding at no cost',
  )
  await review.getByRole('button', { name: 'Publish proposal' }).click()
  await expect(review).toContainText('Reused the current embedding at no cost.')
  await review.getByRole('button', { name: 'Close' }).last().click()
  const after = await historyOf(page, cat.id)
  expect(after).toHaveLength(before.length + 1)
  expect(after[0].data.keywords).toEqual({
    en: ['lazy cat', 'nap'],
    'zh-TW': ['懶貓'],
    'zh-CN': [],
    ja: [],
  })
  await expect(page.getByRole('complementary').getByText('lazy cat · nap').first()).toBeVisible()
})

test('published revisions compare side by side without changing anything', async ({ page }) => {
  const cat = await theCat(page)
  const history = await historyOf(page, cat.id)
  await page.goto(`/#/library?sticker=${cat.id}`)
  await page.getByRole('complementary').getByRole('link', { name: 'Compare revisions' }).click()
  const sheet = page.getByRole('dialog', { name: 'Compare revisions' })
  const from = sheet.getByRole('combobox', { name: 'From' })
  const to = sheet.getByRole('combobox', { name: 'To' })
  await expect(from).toHaveValue(history[1].id)
  await expect(to).toHaveValue(history[0].id)
  const changed = sheet.getByRole('region', { name: 'Changed' })
  await expect(changed.getByRole('group')).toHaveCount(1)
  // The older revision predates keywords, so it says so and nothing is marked as added.
  const keywords = changed.getByRole('group', { name: 'Search keywords' })
  await expect(keywords).toContainText('Not generated for this revision.')
  await expect(keywords).toContainText('lazy cat · nap')
  await expect(keywords.getByRole('insertion')).toHaveCount(0)
  // Nothing here can be chosen or edited.
  await expect(sheet.getByRole('radio')).toHaveCount(0)
  await expect(sheet.getByRole('textbox')).toHaveCount(0)

  await from.selectOption(history[2].id)
  await expect(changed.getByRole('group')).toHaveCount(3)
  await expect(changed.getByRole('group', { name: 'Original lettering' })).toContainText('にゃー')
  await to.selectOption(history[2].id)
  await expect(sheet).toContainText('Choose two different revisions.')
  await sheet.getByRole('button', { name: 'Close' }).last().click()
  await expect(sheet).toBeHidden()
  expect(await historyOf(page, cat.id)).toEqual(history)
})

test('keyword corrections keep to the API limits and show what they change', async ({ page }) => {
  const cat = await theCat(page)
  const before = await historyOf(page, cat.id)
  await page.goto(`/#/library?sticker=${cat.id}&analysis=review`)
  const sheet = page.getByRole('dialog', { name: 'Correct analysis' })
  const save = sheet.getByRole('button', { name: 'Save as proposal' })
  const keywords = sheet.getByRole('group', { name: 'Search keywords' })
  await keywords.getByRole('button', { name: 'Correct Search keywords' }).click()
  const english = keywords.getByRole('textbox', {
    name: 'Your correction to Search keywords, English',
  })
  await expect(english).toBeFocused()
  await expect(english).toHaveValue('lazy cat\nnap')
  // The same terms in another order are the same keywords.
  await english.fill('nap\nlazy cat')
  await expect(save).toBeDisabled()

  // Each language is checked as the API checks it, after the same normalization.
  await english.fill(Array.from({ length: 13 }, (_, index) => `cat ${index + 1}`).join('\n'))
  await expect(english).toHaveAttribute('aria-invalid', 'true')
  await expect(keywords).toContainText('13/12')
  await expect(english).toHaveAccessibleDescription(/Remove 1 to keep 12 or fewer\./)
  await english.fill('nap\nｎａｐ')
  await expect(english).toHaveAccessibleDescription(/“nap” is listed more than once\./)
  await english.fill('x'.repeat(65))
  await expect(english).toHaveAccessibleDescription(/is longer than 64 characters\./)
  await expect(save).toBeDisabled()

  await english.fill('nap\nsleepy cat')
  await expect(english).not.toHaveAttribute('aria-invalid')
  await keywords
    .getByRole('textbox', { name: 'Your correction to Search keywords, 日本語' })
    .fill('ねむい')
  await save.click()
  const review = page.getByRole('dialog', { name: 'Review analysis' })
  await expect(review).toContainText('Your corrections are saved as a proposal.')
  // Terms only one version has are marked in their language's row; shared ones are not.
  const compared = review
    .getByRole('region', { name: 'Changed' })
    .getByRole('group', { name: 'Search keywords' })
  await expect(compared.getByRole('deletion')).toHaveText([/lazy cat/])
  await expect(compared.getByRole('insertion')).toHaveText([/sleepy cat/, /ねむい/])

  // The proposal's keywords are corrected further and the result previewed before publishing.
  await compared.getByRole('button', { name: 'Correct Search keywords' }).click()
  const japanese = compared.getByRole('textbox', {
    name: 'Your correction to Search keywords, 日本語',
  })
  await expect(japanese).toHaveValue('ねむい')
  await japanese.fill('ねむい\nすやすや')
  const histories = historyRequests(page)
  await expect(review).toContainText(
    'Only the search keywords change, so publishing reuses the current embedding at no cost',
  )
  await review.getByRole('button', { name: 'Preview result' }).click()
  await expect(review.getByRole('definition').filter({ hasText: 'すやすや' })).toHaveText(
    'ねむい · すやすや',
  )
  const decision = page.waitForRequest('**/api/stickers/reviews/decide')
  await review.getByRole('button', { name: 'Publish combination' }).click()
  const body = (await decision).postDataJSON()
  const published = {
    en: ['nap', 'sleepy cat'],
    'zh-TW': ['懶貓'],
    'zh-CN': [],
    ja: ['ねむい', 'すやすや'],
  }
  expect(body.action).toBe('merge')
  expect(body.edits).toEqual({ keywords: published })
  await expect(review).toContainText('Reused the current embedding at no cost.')
  // The publication refreshes this sticker's history, never the library's other stickers'.
  await settle(page)
  await expect.poll(() => histories.includes(cat.id)).toBe(true)
  expect(histories.filter((id) => id !== cat.id)).toEqual([])
  await review.getByRole('button', { name: 'Close' }).last().click()
  const after = await historyOf(page, cat.id)
  expect(after).toHaveLength(before.length + 1)
  expect(after[0].data.keywords).toEqual(published)
})

test('search keywords read in all four languages, the interface language first', async ({
  page,
}) => {
  const cat = await theCat(page)
  const history = await historyOf(page, cat.id)
  await page.goto(`/#/library?sticker=${cat.id}`)
  const inspector = page.getByRole('complementary')
  const languages = inspector
    .getByRole('term')
    .filter({ hasText: /^(English|繁體中文|简体中文|日本語)$/ })
  await expect(languages).toHaveText(['English', '繁體中文', '简体中文', '日本語'])
  await expect(languages.last()).toHaveAttribute('lang', 'ja')
  // An empty language reads as none.
  await expect(languages.locator('xpath=following-sibling::dd')).toHaveText([
    'nap · sleepy cat',
    '懶貓',
    'None',
    'ねむい · すやすや',
  ])

  // A revision from before keywords says so rather than showing another revision's.
  await inspector.getByText(`Revision ${history.length - 2}`, { exact: true }).click()
  const opened = inspector.locator('details[open]')
  await expect(opened.getByText('Not generated for this revision.')).toBeVisible()

  await page.getByRole('combobox', { name: 'Interface language' }).selectOption('zh-TW')
  await expect(languages).toHaveText(['繁體中文', 'English', '简体中文', '日本語'])
  await expect(languages.first()).toHaveAttribute('lang', 'zh-TW')
  await expect(opened.getByText('此版本未產生多語關鍵字。')).toBeVisible()
})

test('clearing every keyword is a correction, unlike keywords never generated', async ({
  page,
}) => {
  const cat = await theCat(page)
  const before = await historyOf(page, cat.id)
  await page.goto(`/#/library?sticker=${cat.id}&analysis=review`)
  const sheet = page.getByRole('dialog', { name: 'Correct analysis' })
  const keywords = sheet.getByRole('group', { name: 'Search keywords' })
  await keywords.getByRole('button', { name: 'Correct Search keywords' }).click()
  for (const language of ['English', '繁體中文', '简体中文', '日本語'])
    await keywords
      .getByRole('textbox', { name: `Your correction to Search keywords, ${language}` })
      .fill('')
  const saved = page.waitForRequest('**/api/stickers/reviews/edit')
  await sheet.getByRole('button', { name: 'Save as proposal' }).click()
  // The request says every language is empty, rather than leaving keywords out.
  expect((await saved).postDataJSON().edits).toEqual({
    keywords: { en: [], 'zh-TW': [], 'zh-CN': [], ja: [] },
  })
  const review = page.getByRole('dialog', { name: 'Review analysis' })
  const compared = review
    .getByRole('region', { name: 'Changed' })
    .getByRole('group', { name: 'Search keywords' })
  // Cleared keywords read as none in every language, not as keywords never generated.
  const proposal = compared.getByRole('radio', { name: 'Proposal' })
  await expect(proposal).toHaveAccessibleDescription(/None/)
  await expect(compared).not.toContainText('Not generated for this revision.')
  await expect(compared.getByRole('deletion')).not.toHaveCount(0)
  await review.getByRole('button', { name: 'Preview result' }).click()
  // The preview publishes them as none, and never as missing.
  await expect(review.getByText('None', { exact: true }).filter({ visible: true })).not.toHaveCount(
    0,
  )
  await expect(
    review.getByText('Not generated for this revision.').filter({ visible: true }),
  ).toHaveCount(0)
  const histories = historyRequests(page)
  await review.getByRole('button', { name: 'Keep current version' }).click()
  await expect(review).toContainText('Kept the current version.')
  // Keeping publishes nothing, so no history is fetched again.
  await settle(page)
  expect(histories).toEqual([])
  expect(await historyOf(page, cat.id)).toEqual(before)
})

test('keeping the current version closes a proposal without a new revision', async ({ page }) => {
  const cat = await theCat(page)
  await reanalyze(page, cat.id)
  const before = await historyOf(page, cat.id)
  await page.goto(`/#/library?sticker=${cat.id}&analysis=review`)
  const review = page.getByRole('dialog', { name: 'Review analysis' })
  await review.getByRole('button', { name: 'Use all from the current version' }).click()
  await expect(review).toContainText('The result matches the current version.')
  await expect(review.getByRole('button', { name: /^Publish/ })).toHaveCount(0)
  await review.getByRole('button', { name: 'Keep current version' }).click()
  await expect(review).toContainText('Kept the current version.')
  expect(await historyOf(page, cat.id)).toEqual(before)
  const [latest] = await (
    await page.request.post(`${api}/stickers/reviews`, { data: { id: cat.id } })
  ).json()
  expect(latest).toMatchObject({ decision: 'keep', resultRevisionId: before[0].id })
})

test('a decision from a stale tab is refused and the review reloads', async ({ page }) => {
  const cat = await theCat(page)
  await reanalyze(page, cat.id)
  await page.goto(`/#/library?sticker=${cat.id}&analysis=review`)
  const review = page.getByRole('dialog', { name: 'Review analysis' })
  const publish = review.getByRole('button', { name: 'Publish proposal' })
  await expect(publish).toBeVisible()

  // Hold the stale snapshot through the click. A late event stream refresh would
  // otherwise dismiss the review before the conflicting decision reaches the API.
  const release = await holdJobSnapshot(page)
  expect(await decideReviews(page, 'keep')).toBe(1)
  const before = await historyOf(page, cat.id)
  // Release the snapshot before the conflict response triggers a refresh. Waiting
  // for click() to finish can leave the refresh reading the stale job again.
  const decisionPath = '/api/stickers/reviews/decide'
  page.on('request', (request) => {
    if (request.url().endsWith(decisionPath)) release()
  })
  const decision = page.waitForResponse(`**${decisionPath}`)
  await publish.click()
  expect((await decision).status()).toBe(409)
  const sheet = page.getByRole('dialog', { name: 'Correct analysis' })
  await expect(sheet).toContainText('Nothing was saved because this sticker changed')
  await expect(sheet).toContainText('No proposal is waiting for review.')
  expect(await historyOf(page, cat.id)).toEqual(before)
})

test('a publication names its reach only once collection membership is known', async ({ page }) => {
  const cat = await theCat(page)
  await reanalyze(page, cat.id)
  // Every collection's members are held until the review has opened.
  let release = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/scope', async (route) => {
    await held
    await route.continue()
  })
  await page.goto(`/#/library?sticker=${cat.id}&analysis=review`)
  const review = page.getByRole('dialog', { name: 'Review analysis' })
  const publish = review.getByRole('button', { name: 'Publish proposal' })
  await expect(review).toContainText('Checking which collections search it reaches…')
  await expect(review).not.toContainText('The sticker is in no collection')
  // The review stays usable meanwhile.
  await expect(publish).toBeEnabled()
  release()
  await expect(review).not.toContainText('Checking which collections')
  await expect(review).toContainText(/search in .+ switches|The sticker is in no collection/)
  await page.unroute('**/api/scope')

  // A failed lookup says the reach is unknown, and a retry loads it.
  await page.route('**/api/scope', (route) =>
    route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"Down."}' }),
  )
  await page.reload()
  await expect(
    review.getByText('The collections that list this sticker could not be loaded.'),
  ).toBeVisible()
  await expect(review).toContainText('it is unknown whose search changes')
  await expect(review).not.toContainText('The sticker is in no collection')
  await expect(publish).toBeEnabled()
  await page.unroute('**/api/scope')
  await review.getByRole('button', { name: 'Retry' }).click()
  await expect(
    review.getByText('The collections that list this sticker could not be loaded.'),
  ).toBeHidden()
  await expect(review).toContainText(/search in .+ switches|The sticker is in no collection/)
  await review.getByRole('button', { name: 'Keep current version' }).click()
  await expect(review).toContainText('Kept the current version.')
})

test('a sticker in no collection says publishing changes no search', async ({ page }) => {
  const cat = await theCat(page)
  // Every collection that lists the cat leaves it out for this test, and gets it back after.
  type Collection = { id: string; overrides: { stickerId: string; mode: string }[] }
  const collections: Collection[] = await (await page.request.get(`${api}/collections`)).json()
  const listing: { id: string; mode: string }[] = []
  for (const collection of collections) {
    const scope = await page.request.post(`${api}/scope`, {
      data: { collections: [collection.id] },
    })
    const { stickerIds }: { stickerIds: string[] } = await scope.json()
    if (!stickerIds.includes(cat.id)) continue
    const override = collection.overrides.find((item) => item.stickerId === cat.id)
    listing.push({ id: collection.id, mode: override?.mode ?? 'inherit' })
  }
  const setMode = async (collectionId: string, mode: string) => {
    const response = await page.request.post(`${api}/collections/sticker`, {
      data: { collectionId, stickerId: cat.id, mode },
    })
    expect(response.ok()).toBe(true)
  }
  for (const { id } of listing) await setMode(id, 'exclude')
  expect((await collected(page)).has(cat.id)).toBe(false)
  try {
    // A saved correction makes a proposal that differs from the current version, without paying.
    const saved = await page.request.post(`${api}/stickers/reviews/edit`, {
      data: {
        stickerId: cat.id,
        baseRevisionId: (await theCat(page)).active_revision,
        edits: { description: 'A cat no collection lists.' },
      },
    })
    expect(saved.ok()).toBe(true)
    await page.goto(`/#/library?sticker=${cat.id}&analysis=review`)
    const review = page.getByRole('dialog', { name: 'Review analysis' })
    await expect(review).toContainText(
      'Publishing queues a paid embedding. The sticker is in no collection, so search does not change.',
    )
    await review.getByRole('button', { name: 'Keep current version' }).click()
    await expect(review).toContainText('Kept the current version.')
  } finally {
    for (const { id, mode } of listing) await setMode(id, mode)
  }
})

test('an identical proposal is published whole only until something is corrected', async ({
  page,
}) => {
  const sticker = await another(page)
  await identicalProposal(page, sticker.id)
  const before = await historyOf(page, sticker.id)
  await page.goto(`/#/library?sticker=${sticker.id}&analysis=review`)
  const review = page.getByRole('dialog', { name: 'Review analysis' })
  await expect(review).toContainText('The proposal matches the current version in every field.')
  const keep = review.getByRole('button', { name: 'Keep current version' })
  await expect(review.getByRole('button', { name: 'Publish proposal' })).toBeVisible()

  // A corrected lettering turns publishing into a merge that carries it.
  const lettering = review.getByRole('group', { name: 'Original lettering' })
  await lettering.getByRole('button', { name: 'Correct Original lettering' }).click()
  await lettering
    .getByRole('textbox', { name: 'Your correction to Original lettering' })
    .fill('New lettering')
  await expect(review.getByRole('button', { name: 'Publish proposal' })).toHaveCount(0)
  await expect(review).toContainText('Publishing queues a paid embedding')
  await expect(keep).toBeEnabled()
  await review.getByRole('button', { name: 'Preview result' }).click()
  await expect(review.getByText('New lettering').filter({ visible: true })).toBeVisible()
  const decision = page.waitForRequest('**/api/stickers/reviews/decide')
  await review.getByRole('button', { name: 'Publish combination' }).click()
  expect((await decision).postDataJSON()).toMatchObject({
    action: 'merge',
    fromCandidate: [],
    edits: { text: 'New lettering' },
  })
  await expect(review.getByText('Embedded.')).toBeVisible()
  const after = await historyOf(page, sticker.id)
  expect(after).toHaveLength(before.length + 1)
  expect(after[0]).toMatchObject({ active: true, data: { text: 'New lettering' } })
})

test('a keywords-only correction to an identical proposal reuses the embedding', async ({
  page,
}) => {
  const sticker = await another(page)
  await identicalProposal(page, sticker.id)
  const before = await historyOf(page, sticker.id)
  await page.goto(`/#/library?sticker=${sticker.id}&analysis=review`)
  const review = page.getByRole('dialog', { name: 'Review analysis' })
  await expect(review).toContainText('The proposal matches the current version in every field.')
  const keywords = review.getByRole('group', { name: 'Search keywords' })
  await keywords.getByRole('button', { name: 'Correct Search keywords' }).click()
  await keywords
    .getByRole('textbox', { name: 'Your correction to Search keywords, English' })
    .fill('sleepy')
  await expect(review).toContainText(
    'Only the search keywords change, so publishing reuses the current embedding at no cost',
  )
  const decision = page.waitForRequest('**/api/stickers/reviews/decide')
  await review.getByRole('button', { name: 'Publish combination' }).click()
  const published = { en: ['sleepy'], 'zh-TW': [], 'zh-CN': [], ja: [] }
  expect((await decision).postDataJSON()).toMatchObject({
    action: 'merge',
    fromCandidate: [],
    edits: { keywords: published },
  })
  await expect(review).toContainText('Reused the current embedding at no cost.')
  const after = await historyOf(page, sticker.id)
  expect(after).toHaveLength(before.length + 1)
  expect(after[0].data.keywords).toEqual(published)
  expect(after[0].data.text).toEqual(before[0].data.text)
})

test('the publication outcome names its reach only once collection membership loads', async ({
  page,
}) => {
  const sticker = await another(page)
  const collectionId = await collection(page, 'Review reach', sticker.id)
  const review = page.getByRole('dialog', { name: 'Review analysis' })
  const switched = /Search in .*Review reach.* now uses the new version\./
  const missing = 'The collections that list this sticker could not be loaded.'

  // Published while every collection's members are still loading.
  await keywordProposal(page, sticker.id, 'reach one')
  let release = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/scope', async (route) => {
    await held
    await route.continue()
  })
  await page.goto(`/#/library?sticker=${sticker.id}&analysis=review`)
  await expect(review).toContainText('Checking which collections search it reaches…')
  await review.getByRole('button', { name: 'Publish proposal' }).click()
  await expect(review).toContainText('Published. Checking which collections search switched in…')
  await expect(review).not.toContainText('in no collection')
  release()
  await expect(review).toContainText(switched)
  await page.unroute('**/api/scope')

  // Published while the lookup fails: unknown, never none, until a retry loads it.
  await keywordProposal(page, sticker.id, 'reach two')
  await page.route('**/api/scope', (route) => route.fulfill(unavailable))
  await page.goto(`/#/library?sticker=${sticker.id}&analysis=review`)
  await page.reload()
  await expect(review.getByText(missing).first()).toBeVisible()
  await expect(review.getByRole('button', { name: 'Keep current version' })).toBeEnabled()
  await review.getByRole('button', { name: 'Publish proposal' }).click()
  await expect(review).toContainText('Reused the current embedding at no cost.')
  await expect(review).toContainText('it is unknown whose search switched')
  await expect(review).not.toContainText('in no collection')
  await page.unroute('**/api/scope')
  await review.getByRole('button', { name: 'Retry' }).click()
  await expect(review).toContainText(switched)
  await expect(review.getByText(missing)).toBeHidden()

  // Members loaded before publishing, then a refresh after it fails: the cached reach gives way.
  await keywordProposal(page, sticker.id, 'reach three')
  await page.goto(`/#/library?sticker=${sticker.id}&analysis=review`)
  await page.reload()
  await expect(review).toContainText(/search in .*Review reach.* switches right away/)
  await page.route('**/api/scope', (route) => route.fulfill(unavailable))
  await review.getByRole('button', { name: 'Publish proposal' }).click()
  await expect(review).toContainText('Reused the current embedding at no cost.')
  await expect(review).toContainText('it is unknown whose search switched')
  await expect(review).not.toContainText(switched)
  await page.unroute('**/api/scope')
  await review.getByRole('button', { name: 'Retry' }).click()
  await expect(review).toContainText(switched)

  // The API agrees: the sticker is a member, and every proposal was published.
  const scope = await page.request.post(`${api}/scope`, { data: { collections: [collectionId] } })
  expect((await scope.json()).stickerIds).toContain(sticker.id)
  const [active] = await historyOf(page, sticker.id)
  expect(active.data.keywords).toMatchObject({ en: ['reach three'] })
})

test('a retried lookup reaches a collection that listed the sticker meanwhile', async ({
  page,
}) => {
  const sticker = await another(page)
  // The collection exists before the review opens, without the sticker.
  const collectionId = await collection(page, 'Shared space')
  async function prepareRetry(term: string) {
    await keywordProposal(page, sticker.id, term)
    // A completed job triggers a background scope refresh. Only the manual retry
    // should discover the new membership in this test.
    await holdJobSnapshot(page)
    await page.route('**/api/scope', (route) => route.fulfill(unavailable))
  }
  await prepareRetry('shared')
  await page.goto(`/#/library?sticker=${sticker.id}&analysis=review`)
  const review = page.getByRole('dialog', { name: 'Review analysis' })
  await expect(review).toContainText('it is unknown whose search changes')
  await review.getByRole('button', { name: 'Publish proposal' }).click()
  await expect(review).toContainText('it is unknown whose search switched')
  // Another tab lists the sticker; only the effective scope knows.
  const listed = await page.request.post(`${api}/collections/sticker`, {
    data: { collectionId, stickerId: sticker.id, mode: 'include' },
  })
  expect(listed.ok()).toBe(true)
  await page.unroute('**/api/scope')
  // A single retry refreshes every collection's membership.
  const retried = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/scope') &&
      response.ok() &&
      response.request().method() === 'GET',
  )
  await review.getByRole('button', { name: 'Retry' }).click()
  expect(await (await retried).json()).toContainEqual({
    collectionId,
    stickerIds: expect.arrayContaining([sticker.id]),
  })
  await expect(review).toContainText(/Search in .*Shared space.* now uses the new version\./)
  await expect(review).not.toContainText('in no collection')
  await page.unroute('**/api/jobs/sync')

  // Taken out again, the next publication says so once its lookup succeeds.
  const removed = await page.request.post(`${api}/collections/sticker`, {
    data: { collectionId, stickerId: sticker.id, mode: 'exclude' },
  })
  expect(removed.ok()).toBe(true)
  await prepareRetry('shared again')
  await page.goto(`/#/library?sticker=${sticker.id}&analysis=review`)
  await page.reload()
  await review.getByRole('button', { name: 'Publish proposal' }).click()
  await expect(review).toContainText('it is unknown whose search switched')
  await page.unroute('**/api/scope')
  await review.getByRole('button', { name: 'Retry' }).click()
  await expect(review).not.toContainText('it is unknown whose search switched')
  await expect(review).toContainText(/now uses the new version|in no collection/)
  await expect(review).not.toContainText('Shared space')
})

test('a renamed profile reads the same in the preview, the request and the revision', async ({
  page,
}) => {
  const sticker = await another(page)
  const created = await page.request.post(`${api}/characters`, { data: { name: 'PreviousName' } })
  expect(created.ok()).toBe(true)
  const { id } = await created.json()
  const saved = await page.request.post(`${api}/stickers/reviews/edit`, {
    data: {
      stickerId: sticker.id,
      baseRevisionId: sticker.active_revision,
      edits: { characters: [{ name: 'PreviousName', characterId: id, variantId: null }] },
    },
  })
  expect(saved.ok()).toBe(true)
  const renamed = await page.request.post(`${api}/characters/update`, {
    data: { id, name: 'CurrentName' },
  })
  expect(renamed.ok()).toBe(true)
  await page.goto(`/#/library?sticker=${sticker.id}&analysis=review`)
  const review = page.getByRole('dialog', { name: 'Review analysis' })
  await review.getByRole('button', { name: 'Correct Characters' }).click()
  await review.getByRole('textbox', { name: 'Add a subject' }).fill('SecondSubject')
  await review.getByRole('button', { name: 'Add subject', exact: true }).click()
  await review.getByRole('button', { name: 'Preview result' }).click()
  // The preview names the linked character as the API will publish it, beside the new subject.
  const linked = review.getByRole('link', { name: 'CurrentName' }).filter({ visible: true })
  await expect(linked.locator('xpath=..')).toHaveText(/CurrentName · SecondSubject/)
  await expect(review.getByText('PreviousName').filter({ visible: true })).toHaveCount(0)
  const decision = page.waitForRequest('**/api/stickers/reviews/decide')
  await review.getByRole('button', { name: 'Publish combination' }).click()
  const { edits } = (await decision).postDataJSON()
  expect(edits.characters).toEqual([
    { name: 'CurrentName', characterId: id, variantId: null },
    { name: 'SecondSubject', characterId: null, variantId: null },
  ])
  await expect(review.getByText('Embedded.')).toBeVisible()
  const [active] = await historyOf(page, sticker.id)
  expect(active.data).toMatchObject({
    characters: ['CurrentName', 'SecondSubject'],
    characterIds: [id, null],
  })
  // The proposal keeps the name it was saved with.
  const reviews = await (
    await page.request.post(`${api}/stickers/reviews`, { data: { id: sticker.id } })
  ).json()
  expect(reviews[0].candidate.characters).toEqual(['PreviousName'])
})

test('a failed lookup reads the same in Traditional Chinese on a phone', async ({ page }) => {
  // Its own collection lists whichever sticker this test reviews.
  const sticker = await another(page)
  await collection(page, '手機收藏集', sticker.id)
  await keywordProposal(page, sticker.id, 'reach four')
  await page.setViewportSize({ width: 375, height: 812 })
  await page.addInitScript(() => window.localStorage.setItem('stickoji.locale', 'zh-TW'))
  await page.route('**/api/scope', (route) => route.fulfill(unavailable))
  await page.goto(`/#/library?sticker=${sticker.id}&analysis=review`)
  const review = page.getByRole('dialog', { name: '審核分析結果' })
  await expect(review).toContainText('無法載入收錄這張貼圖的收藏集')
  await review.getByRole('button', { name: '發布提案' }).click()
  await expect(review).toContainText(
    '已發布。無法載入收錄這張貼圖的收藏集，因此不確定哪些搜尋已切換。',
  )
  await page.unroute('**/api/scope')
  await review.getByRole('button', { name: '重試' }).click()
  await expect(review).toContainText('的搜尋已改用新版本。')
  await expect(review).not.toContainText('無法載入收錄這張貼圖的收藏集')
  expect(await review.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0)
})

test('the review fits a phone and reads in Traditional Chinese', async ({ page }) => {
  const cat = await theCat(page)
  await reanalyze(page, cat.id)
  await page.setViewportSize({ width: 375, height: 812 })
  await page.addInitScript(() => window.localStorage.setItem('stickoji.locale', 'zh-TW'))
  await page.goto(`/#/library?sticker=${cat.id}&analysis=review`)
  const review = page.getByRole('dialog', { name: '審核分析結果' })
  const art = review.getByRole('img', { name: code })
  await expect(art).toBeInViewport()
  expect(await review.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0)
  // The artwork stays pinned while the versions scroll beneath it.
  await review.getByRole('group', { name: '動態' }).scrollIntoViewIfNeeded()
  await expect(art).toBeInViewport()
  // The simulated proposal has no keywords, and the current ones list Chinese first.
  const keywords = review.getByRole('group', { name: '搜尋關鍵字' })
  await expect(keywords).toContainText('此版本未產生多語關鍵字。')
  await expect(keywords.getByRole('term').first()).toHaveText('繁體中文')
  await review.getByRole('button', { name: '保留目前版本' }).click()
  await expect(review).toContainText('已保留目前版本。')
})

// Last, because the failed job it leaves blocks further work on the cat.
test('a failed embedding keeps the current version and can be retried', async ({ page }) => {
  const cat = await theCat(page)
  const before = await historyOf(page, cat.id)
  await page.goto(`/#/library?sticker=${cat.id}&analysis=review`)
  const sheet = page.getByRole('dialog', { name: 'Correct analysis' })
  const description = sheet.getByRole('group', { name: 'Description' })
  await description.getByRole('button', { name: 'Correct Description' }).click()
  // The simulated embedding fails on this word.
  await description
    .getByRole('textbox', { name: 'Your correction to Description' })
    .fill('A cat naps through an outage.')
  await sheet.getByRole('button', { name: 'Save as proposal' }).click()
  const review = page.getByRole('dialog', { name: 'Review analysis' })
  await review.getByRole('button', { name: 'Publish proposal' }).click()
  const stopped = review.getByText('The embedding stopped, so the current version stays active.')
  await expect(stopped).toBeVisible()
  expect(await historyOf(page, cat.id)).toEqual(before)

  const retried = page.waitForResponse('**/api/jobs/retry')
  await review.getByRole('button', { name: 'Retry' }).click()
  expect((await retried).ok()).toBe(true)
  await settle(page)
  await expect(stopped).toBeVisible()
  expect(await historyOf(page, cat.id)).toEqual(before)
})
