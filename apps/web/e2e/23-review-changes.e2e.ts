import type { Page } from '@playwright/test'
import { analysis, job } from '../src/testing/fixtures'
import type { Analysis, PostResponse } from '../src/types/api'
import { fail, hold, mockDashboard, refocus } from './mock-api'
import { api, expect, test } from './test'

const proposal = (
  reviewId: string,
  fields: Partial<Analysis>,
): PostResponse<'/stickers/reviews'>[number] => ({
  stickerId: 'cat',
  baseRevisionId: 'r1',
  reviewId,
  createdAt: '2026-12-02T00:00:00Z',
  model: 'simulated',
  promptVersion: '1',
  candidate: analysis(fields),
  decision: null,
  resultRevisionId: null,
})

type Server = Awaited<ReturnType<typeof mockDashboard>>

// Opens sticker "cat" for review, or for correction without a proposal. Changing what the server
// holds acts as another admin, and a refresh brings the change.
async function openReview(page: Page, first?: ReturnType<typeof proposal>) {
  const server = await mockDashboard(page)
  if (first) server['/stickers/reviews'] = [first]
  await page.goto('/#/library?sticker=cat&analysis=review')
  const sheet = page.getByRole('dialog', { name: /analysis$/ })
  const button = (name: string) => sheet.getByRole('button', { name, exact: true })
  const correction = (field: string) =>
    sheet.getByRole('textbox', { name: `Your correction to ${field}`, exact: true })
  const correct = async (field: string, text: string) => {
    await button(`Correct ${field}`).click()
    await correction(field).fill(text)
  }
  return {
    server,
    sheet,
    button,
    correction,
    correct,
    subject: sheet.getByRole('textbox', { name: 'Add a subject' }),
    waiting: sheet.getByRole('region', { name: 'Your corrections are kept here' }),
    use: button('Use my corrections'),
    discard: button('Discard my corrections'),
  }
}

// Another admin's proposal replaces the one under review.
async function reanalyze(page: Page, server: Server, fields: Partial<Analysis>, reviewId = 'p2') {
  server['/stickers/reviews'] = [proposal(reviewId, fields)]
  await refocus(page, '/stickers/reviews')
}

// The bodies of the requests that save or publish something.
function sentTo(page: Page, path: string) {
  const bodies: unknown[] = []
  page.on('request', (request) => {
    if (request.url() === api + path) bodies.push(request.postDataJSON())
  })
  return bodies
}

const question = (page: Page) => page.getByRole('dialog', { name: 'Discard your changes?' })

test('a correction survives a decision made elsewhere', async ({ page }) => {
  const saved = sentTo(page, '/stickers/reviews/edit')
  const first = proposal('p1', { description: 'A yellow cat waves.' })
  const { sheet, button, correction, correct, waiting, use } = await openReview(page, first)
  await correct('Description', 'A cat bows.')
  first.decision = 'keep'
  first.resultRevisionId = 'r1'
  await refocus(page, '/stickers/reviews')
  await expect(sheet).toHaveAccessibleName('Correct analysis')
  await expect(waiting).toContainText('This sticker changed while you were correcting it.')
  await expect(waiting).toContainText('A cat bows.')
  await use.click()
  await expect(waiting).toBeHidden()
  await expect(correction('Description')).toHaveValue('A cat bows.')
  await button('Save as proposal').click()
  const edits = { description: 'A cat bows.' }
  await expect.poll(() => saved).toEqual([{ stickerId: 'cat', baseRevisionId: 'r1', edits }])
})

test('a correction is sent only with the review it is used in', async ({ page }) => {
  const decided = sentTo(page, '/stickers/reviews/decide')
  const first = proposal('p1', { description: 'A yellow cat waves.' })
  const review = await openReview(page, first)
  const { server, button, correction, correct, waiting, use } = review
  await correct('Description', 'A cat bows.')
  await reanalyze(page, server, { description: 'A cat greets.' })
  await expect(waiting).toContainText('A cat bows.')
  await expect(review.sheet.getByText('Use or discard your corrections first.')).toBeVisible()
  for (const name of ['Keep current version', 'Publish proposal']) {
    await expect(button(name)).toHaveAttribute('aria-disabled', 'true')
    await button(name).press('Enter')
  }
  // The next change finds them still waiting, and once more after they were used.
  await reanalyze(page, server, { description: 'A cat nods.' }, 'p3')
  await expect(waiting).toContainText('A cat bows.')
  await use.click()
  await correction('Description').fill('A cat bows twice.')
  await reanalyze(page, server, { description: 'A cat smiles.' }, 'p4')
  await expect(waiting).toContainText('A cat bows twice.')
  await use.click()
  expect(decided).toEqual([])
  await button('Publish combination').click()
  await expect
    .poll(() => decided)
    .toEqual([
      {
        stickerId: 'cat',
        baseRevisionId: 'r1',
        reviewId: 'p4',
        action: 'merge',
        fromCandidate: [],
        edits: { description: 'A cat bows twice.' },
      },
    ])
})

test('a correction stays readable while another version is published', async ({ page }) => {
  const first = proposal('p1', { description: 'A yellow cat waves.' })
  const { server, sheet, button, correction, correct, waiting, use } = await openReview(page, first)
  await correct('Description', 'A cat bows.')
  const running = job('j1', { sticker_id: 'cat', state: 'running' })
  first.decision = 'accept'
  server['/jobs'].push(running)
  await refocus(page, '/stickers/reviews')
  await expect(sheet).toContainText('This sticker has an unfinished job.')
  await expect(waiting).toContainText('A cat bows.')
  await expect(use).toHaveAttribute('aria-disabled', 'true')
  await expect(use).toHaveAttribute('title', 'You can use them once the review is ready.')
  await use.press('Enter')
  await expect(waiting).toContainText('A cat bows.')

  const outage = await fail(page, '/stickers/history')
  const [current] = server['/stickers/history']
  server['/stickers/history'] = [
    { ...current!, id: 'r2', data: first.candidate },
    { ...current!, active: false },
  ]
  server['/stickers'][0]!.active_revision = 'r2'
  running.state = 'completed'
  await refocus(page, '/stickers/sync')
  await expect(button('Retry')).toBeVisible({ timeout: 30_000 })
  await expect(waiting).toContainText('A cat bows.')
  await expect(use).toHaveAttribute('aria-disabled', 'true')
  await outage.dispose()
  await button('Retry').click()
  await use.click()
  await expect(sheet).toContainText('Revision 2')
  await expect(correction('Description')).toHaveValue('A cat bows.')
})

test('discarding corrections leaves the new review as it came', async ({ page }) => {
  const first = proposal('p1', { description: 'A yellow cat waves.' })
  const { server, sheet, correct, waiting, discard } = await openReview(page, first)
  await correct('Description', 'A cat bows.')
  await reanalyze(page, server, { description: 'A cat greets.' })
  await expect(waiting).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(question(page)).toBeVisible()
  await question(page).getByRole('button', { name: 'Keep editing' }).click()
  await expect(waiting).toContainText('A cat bows.')
  await discard.click()
  await expect(waiting).toBeHidden()
  const description = sheet.getByRole('group', { name: 'Description', exact: true })
  await expect(description.getByRole('radio', { name: 'Proposal' })).toBeChecked()
  await expect(description.getByRole('radio')).toHaveCount(2)
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
})

test('a refused decision says so and keeps the correction', async ({ page }) => {
  const first = proposal('p1', { description: 'A yellow cat waves.' })
  const { server, button, correct, waiting } = await openReview(page, first)
  await correct('Description', 'A cat bows.')
  server['/stickers/reviews'] = [proposal('p2', { description: 'A cat greets.' })]
  await fail(page, '/stickers/reviews/decide', 409)
  await button('Publish combination').click()
  await expect(waiting).toContainText('Nothing was saved because this sticker changed')
  await expect(waiting).toContainText('A cat bows.')
})

test('only what was typed waits for an answer', async ({ page }) => {
  const first = proposal('p1', { description: 'A yellow cat waves.', text: 'Hi' })
  const { server, sheet, button, correct, waiting } = await openReview(page, first)
  await button('Correct Description').click()
  await sheet
    .getByRole('group', { name: 'Original lettering', exact: true })
    .getByText('Current version', { exact: true })
    .click()
  await reanalyze(page, server, { description: 'A cat greets.' })
  await expect(sheet).toContainText('A cat greets.')
  await expect(waiting).toBeHidden()
  // Nor does a correction the new version already has.
  await correct('Description', 'A cat bows.')
  await reanalyze(page, server, { description: 'A cat bows.' }, 'p3')
  await expect(button('Correct Description')).toBeVisible()
  await expect(waiting).toBeHidden()
})

test('every corrected field comes back, with a subject not added yet', async ({ page }) => {
  const first = proposal('p1', { description: 'A yellow cat waves.', characters: ['cat'] })
  const review = await openReview(page, first)
  const { server, sheet, button, correction, correct, subject, waiting, use } = review
  await correct('Intent', 'polite greeting\nthanks')
  await button('Correct Search keywords').click()
  const keywords = sheet.getByRole('textbox', { name: 'Search keywords, English' })
  await keywords.fill('bow')
  await button('Correct Characters').click()
  await subject.fill('dog')
  await reanalyze(page, server, { description: 'Two cats greet.', characters: ['cat', 'kitten'] })
  for (const text of ['polite greeting', 'bow', 'dog']) await expect(waiting).toContainText(text)
  await use.click()
  await expect(subject).toHaveValue('dog')
  await expect(sheet.getByRole('textbox', { name: 'Name of subject 2' })).toHaveValue('kitten')
  await expect(keywords).toHaveValue('bow')
  await expect(correction('Intent')).toHaveValue('polite greeting\nthanks')
})

test('text typed during a save waits beside the proposal it made', async ({ page }) => {
  const { server, button, correction, correct, waiting } = await openReview(page)
  await correct('Description', 'A cat bows.')
  const release = await hold(page, '/stickers/reviews/edit')
  await button('Save as proposal').click()
  await correction('Description').fill('A cat bows twice.')
  server['/stickers/reviews'] = [proposal('p1', { description: 'A cat bows.' })]
  release()
  await expect(waiting).toContainText('A cat bows twice.')
})

test('your own decision asks nothing and takes no more typing', async ({ page }) => {
  const first = proposal('p1', { description: 'A yellow cat waves.' })
  const { server, sheet, button, correction, correct, waiting } = await openReview(page, first)
  await correct('Description', 'A cat bows.')
  const publishing = job('j1', { sticker_id: 'cat', state: 'queued' })
  await page.route(api + '/stickers/reviews/decide', (route) => route.fulfill({ json: publishing }))
  const release = await hold(page, '/stickers/reviews/decide')
  await button('Publish combination').click()
  await expect(button('Publishing…')).toBeVisible()
  await correction('Description').focus()
  await page.keyboard.type(' Twice.')
  await expect(correction('Description')).toHaveValue('A cat bows.')
  // A refresh shows the decision before its answer arrives.
  first.decision = 'merge'
  server['/jobs'].push(publishing)
  await refocus(page, '/stickers/reviews')
  await expect(sheet).toContainText('This sticker has an unfinished job.')
  await expect(waiting).toBeHidden()
  release()
  await expect(sheet).toContainText('Decision saved')
  await expect(waiting).toBeHidden()
})

test("one sticker's corrections are not offered for another", async ({ page }) => {
  const { server, sheet, button, correct, waiting } = await openReview(page)
  server['/stickers'][1]!.active_revision = 'r1'
  await refocus(page, '/stickers/sync')
  await correct('Description', 'A cat bows.')
  await page.evaluate(() => {
    window.location.hash = '#/library?sticker=dog&analysis=review'
  })
  await question(page).getByRole('button', { name: 'Discard changes' }).click()
  await expect(sheet).toContainText('dogdig')
  await expect(button('Correct Description')).toBeVisible()
  await expect(waiting).toBeHidden()
})

test('the keyboard alone finds the corrections and uses them', async ({ page }) => {
  const first = proposal('p1', { description: 'A yellow cat waves.' })
  const { server, correction, correct, waiting, use } = await openReview(page, first)
  await correct('AI tags', 'bow')
  await correct('Description', 'A cat bows')
  await reanalyze(page, server, { description: 'A cat greets.' })
  // The field is gone. Keys meant for it answer nothing.
  await expect(waiting).toBeFocused()
  await page.keyboard.type(' twice.')
  await page.keyboard.press('Enter')
  await expect(waiting).toContainText('A cat bows')
  await page.keyboard.press('Tab')
  await expect(use).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(waiting).toBeHidden()
  await expect(correction('AI tags')).toHaveValue('bow')
  await expect(correction('Description')).toBeFocused()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type('A cat bows twice.')
  await expect(correction('Description')).toHaveValue('A cat bows twice.')
})

test('a session check does not bring the corrections into view again', async ({ page }) => {
  const first = proposal('p1', { description: 'A yellow cat waves.' })
  const { server, sheet, correct, waiting } = await openReview(page, first)
  server['/auth/session'] = { mode: 'telegram', account: { userId: '456', role: 'admin' } }
  await page.reload()
  await correct('Description', 'A cat bows.')
  await reanalyze(page, server, { description: 'A cat greets.' })
  await expect(waiting).toBeInViewport()
  const last = sheet.getByRole('region', { name: 'Not part of this review' })
  await last.scrollIntoViewIfNeeded()
  await expect(waiting).not.toBeInViewport()
  const finish = await hold(page, '/auth/session')
  await page.evaluate(() => new BroadcastChannel('stickoji:session').postMessage('check'))
  await expect(last).toBeHidden()
  finish()
  await expect(last).toBeVisible()
  // Effects run a moment after the page is back.
  await page.waitForTimeout(100)
  await expect(waiting).toContainText('A cat bows.')
  await expect(waiting).not.toBeInViewport()
})

const notAdded = 'Add the subject you typed, or clear it, before you continue.'
const subjects = (...names: string[]) =>
  names.map((name) => ({ name, characterId: null, variantId: null }))

test('publishing waits until the keyboard adds a typed subject', async ({ page }) => {
  const decided = sentTo(page, '/stickers/reviews/decide')
  const first = proposal('p1', { description: 'A yellow cat waves.', characters: ['cat'] })
  const { sheet, button, subject } = await openReview(page, first)
  await button('Correct Characters').press('Enter')
  await expect(subject).toBeFocused()
  await page.keyboard.type('dog')
  await button('Publish proposal').press('Enter')
  await expect(sheet.getByText(notAdded)).toBeVisible()
  await expect(button('Publish proposal')).toBeFocused()
  expect(decided).toEqual([])
  await subject.press('Enter')
  await expect(sheet.getByText(notAdded)).toBeHidden()
  await button('Publish combination').press('Enter')
  const target = { stickerId: 'cat', baseRevisionId: 'r1', reviewId: 'p1' }
  const edits = { characters: subjects('cat', 'dog') }
  await expect
    .poll(() => decided)
    .toEqual([{ ...target, action: 'merge', fromCandidate: ['description'], edits }])
})

test('saving waits until a typed subject is cleared or added', async ({ page }) => {
  const saved = sentTo(page, '/stickers/reviews/edit')
  const { sheet, button, correct, subject } = await openReview(page)
  await button('Correct Characters').click()
  await subject.fill('dog')
  await expect(sheet.getByText(notAdded)).toBeVisible()
  await correct('Description', 'A cat bows.')
  await button('Save as proposal').press('Enter')
  await expect(sheet.getByText(notAdded)).toBeVisible()
  expect(saved).toEqual([])
  await subject.clear()
  await button('Save as proposal').click()
  const target = { stickerId: 'cat', baseRevisionId: 'r1' }
  const description = 'A cat bows.'
  await expect.poll(() => saved).toEqual([{ ...target, edits: { description } }])
  await subject.fill('dog')
  await button('Add subject').click()
  await button('Save as proposal').click()
  await expect
    .poll(() => saved.slice(1))
    .toEqual([{ ...target, edits: { description, characters: subjects('dog') } }])
})

test('only another version or keeping leaves a typed subject out', async ({ page }) => {
  const decided = sentTo(page, '/stickers/reviews/decide')
  const first = proposal('p1', { description: 'A yellow cat waves.', characters: ['cat'] })
  const { sheet, button, subject } = await openReview(page, first)
  await button('Correct Characters').click()
  await subject.fill('dog')
  await expect(button('Publish proposal')).toBeDisabled()
  const characters = sheet.getByRole('group', { name: 'Characters', exact: true })
  await characters.getByText('Proposal', { exact: true }).click()
  await expect(button('Publish proposal')).toBeEnabled()
  // Typing chooses the correction again, as in every other field.
  await subject.fill('dogs')
  await expect(characters.getByRole('radio', { name: 'Your correction' })).toBeChecked()
  await expect(button('Publish proposal')).toBeDisabled()
  // Keeping drops every correction, so it does not wait for this one.
  await button('Keep current version').click()
  const target = { stickerId: 'cat', baseRevisionId: 'r1', reviewId: 'p1' }
  await expect.poll(() => decided).toEqual([{ ...target, action: 'keep' }])
})

test('keeping is not recommended while a typed subject waits', async ({ page }) => {
  const first = proposal('p1', { description: 'A yellow cat waves.' })
  const { sheet, button, subject } = await openReview(page, first)
  await button('Use all from the current version').click()
  const keep = button('Keep current version')
  const primary = 'rgb(184, 58, 37)'
  await expect(sheet.getByText('The result matches the current version.')).toBeVisible()
  await expect(keep).toHaveCSS('background-color', primary)
  await button('Correct Characters').click()
  await subject.fill('dog')
  await expect(sheet.getByText(notAdded)).toBeVisible()
  await expect(keep).not.toHaveCSS('background-color', primary)
  await subject.press('Enter')
  await expect(button('Publish combination')).toHaveCSS('background-color', primary)
})

test.describe('on a phone in Traditional Chinese', () => {
  test.use({ locale: 'zh-TW', viewport: { width: 390, height: 844 } })

  test('the corrections come into view with both answers', async ({ page }) => {
    const server = await mockDashboard(page)
    server['/stickers/reviews'] = [proposal('p1', { description: 'A yellow cat waves.' })]
    await page.goto('/#/library?sticker=cat&analysis=review')
    const sheet = page.getByRole('dialog', { name: '審核分析結果' })
    const button = (name: string) => sheet.getByRole('button', { name, exact: true })
    await button('修正搜尋關鍵字').click()
    const keywords = sheet.getByRole('textbox', { name: '你對搜尋關鍵字的修正：繁體中文' })
    await keywords.fill('鞠躬')
    await reanalyze(page, server, { description: 'A cat greets.' })
    const waiting = sheet.getByRole('region', { name: '你的修正會保留在這裡' })
    await expect(waiting).toContainText('鞠躬')
    await expect(waiting).toBeInViewport({ ratio: 1 })
    for (const name of ['採用我的修正', '捨棄我的修正'])
      await expect(button(name)).toBeInViewport({ ratio: 1 })
    await expect(sheet.getByText('請先採用或捨棄你的修正。')).toBeInViewport({ ratio: 1 })
    await button('採用我的修正').click()
    await expect(keywords).toHaveValue('鞠躬')
  })

  test('the note about a typed subject fits beside both decisions', async ({ page }) => {
    const server = await mockDashboard(page)
    server['/stickers/reviews'] = [proposal('p1', { description: 'A yellow cat waves.' })]
    await page.goto('/#/library?sticker=cat&analysis=review')
    const sheet = page.getByRole('dialog', { name: '審核分析結果' })
    const button = (name: string) => sheet.getByRole('button', { name, exact: true })
    await button('修正角色').click()
    await sheet.getByRole('textbox', { name: '新增主體' }).fill('狗')
    await expect(sheet.getByText('請先加入或清除你輸入的主體。')).toBeInViewport({ ratio: 1 })
    for (const name of ['保留目前版本', '發布提案'])
      await expect(button(name)).toBeInViewport({ ratio: 1 })
    await expect(button('發布提案')).toBeDisabled()
    await button('加入主體').click()
    await expect(button('發布組合結果')).toBeEnabled()
  })
})
