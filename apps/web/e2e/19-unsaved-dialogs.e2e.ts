import type { Locator, Page, Route } from '@playwright/test'
import { analysis, job } from '../src/testing/fixtures'
import type { PostResponse } from '../src/types/api'
import { fail, mockDashboard } from './mock-api'
import { api, expect, test } from './test'

const reviewLink = '/#/library?sticker=cat&analysis=review'

const proposal: PostResponse<'/stickers/reviews'>[number] = {
  stickerId: 'cat',
  baseRevisionId: 'r1',
  reviewId: 'p1',
  createdAt: '2026-12-02T00:00:00Z',
  model: 'simulated',
  promptVersion: '1',
  candidate: analysis({ description: 'A yellow cat waves.' }),
  decision: null,
  resultRevisionId: null,
}

// The closed sheet leaves the document a moment later. An address that asks for it again before
// then would leave it closed.
async function openReview(page: Page) {
  await expect(page.locator('dialog')).toHaveCount(0)
  await page.goto(reviewLink)
}

const question = (page: Page) => page.getByRole('dialog', { name: 'Discard your changes?' })

const click = (name: string) => (dialog: Locator) =>
  dialog.getByRole('button', { name, exact: true }).click()

const pressEscape = (dialog: Locator) => dialog.page().keyboard.press('Escape')

// The browser reports a frame late that the question closed, and Escape waits for that.
async function expectAnswered(asked: Locator) {
  await expect(asked).toBeHidden()
  await asked.page().evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)))
}

async function keepEditing(asked: Locator, label = 'Keep editing') {
  await click(label)(asked)
  await expectAnswered(asked)
}

// Closing without edits is instant. With them, every way asks and can go back to the edits.
async function expectQuestion(
  dialog: Locator,
  {
    ways,
    open,
    edit,
    expectEdited,
  }: {
    ways: ((dialog: Locator) => Promise<void>)[]
    open: () => Promise<unknown>
    edit: () => Promise<void>
    expectEdited: () => Promise<void>
  },
) {
  const page = dialog.page()
  for (const close of ways) {
    await open()
    await expect(dialog).toBeVisible()
    await close(dialog)
    await expect(dialog).toBeHidden()
  }
  await open()
  await edit()
  for (const close of ways) {
    await close(dialog)
    await expect(question(page)).toBeVisible()
    await keepEditing(question(page))
    await expectEdited()
  }
  for (const close of ways) {
    await close(dialog)
    await click('Discard changes')(question(page))
    await expect(dialog).toBeHidden()
    await expect(question(page)).toBeHidden()
    await open()
    await edit()
  }
}

test('every way of closing a correction asks once something is typed', async ({ page }) => {
  await mockDashboard(page)
  const sheet = page.getByRole('dialog', { name: 'Correct analysis' })
  const description = sheet.getByRole('textbox', { name: 'Your correction to Description' })
  await expectQuestion(sheet, {
    ways: [pressEscape, click('Close'), click('Cancel')],
    open: () => openReview(page),
    edit: async () => {
      await click('Correct Description')(sheet)
      await description.fill('A cat bows.')
    },
    expectEdited: () => expect(description).toHaveValue('A cat bows.'),
  })
})

test('every way of closing a review asks once another version is picked', async ({ page }) => {
  await mockDashboard(page)
  await page.route(api + '/stickers/reviews', (route) => route.fulfill({ json: [proposal] }))
  const sheet = page.getByRole('dialog', { name: 'Review analysis' })
  const field = sheet.getByRole('group', { name: 'Description', exact: true })
  await expectQuestion(sheet, {
    ways: [pressEscape, click('Close'), click('Decide later')],
    open: () => openReview(page),
    edit: () => field.getByText('Current version', { exact: true }).click(),
    expectEdited: () => expect(field.getByRole('radio', { name: 'Current version' })).toBeChecked(),
  })
})

test('a subject typed but not added is an edit until its correction is discarded', async ({
  page,
}) => {
  await mockDashboard(page)
  await page.goto(reviewLink)
  const sheet = page.getByRole('dialog', { name: 'Correct analysis' })
  await click('Correct Characters')(sheet)
  const subject = sheet.getByRole('textbox', { name: 'Add a subject' })
  await subject.fill('cat')
  await page.keyboard.press('Escape')
  await keepEditing(question(page))
  await expect(subject).toHaveValue('cat')
  await click('Discard your correction to Characters')(sheet)
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
})

// Holds each request until the test answers it.
async function answerByHand(page: Page, path: string) {
  const held: Route[] = []
  await page.route(api + path, (route) => {
    held.push(route)
  })
  return async (response: Parameters<Route['fulfill']>[0]) => {
    await expect.poll(() => held.length).toBe(1)
    await held.pop()!.fulfill(response)
  }
}

// A correction with a typed description, ready to be closed.
async function correctDescription(page: Page, text: string) {
  await mockDashboard(page)
  await page.goto(reviewLink)
  const sheet = page.getByRole('dialog', { name: 'Correct analysis' })
  await click('Correct Description')(sheet)
  const description = sheet.getByRole('textbox', { name: 'Your correction to Description' })
  await description.fill(text)
  return { sheet, description }
}

test('pressing Escape repeatedly never gets past the question', async ({ page }) => {
  const { sheet, description } = await correctDescription(page, 'A cat bows.')
  // Chromium closes a dialog that only refuses to, unless something else happens in between.
  // Playwright's own checks count, so nothing looks at the page until the last press.
  for (let press = 0; press < 11; press += 1) await page.keyboard.press('Escape')
  // Every press answered in turn: the odd ones asked and the even ones kept editing.
  await expect(question(page)).toBeVisible()
  await expect(sheet).toBeVisible()
  await expect(description).toHaveValue('A cat bows.')
})

test('another Escape right after keeping the edits asks again', async ({ page }) => {
  await correctDescription(page, 'A cat bows.')
  // Faster than the browser reports that the question closed.
  await page.evaluate(async () => {
    for (let press = 0; press < 3; press += 1) {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      await Promise.resolve()
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  })
  await expect(question(page)).toBeVisible()
})

test("a close request without a key asks too, as from Android's back gesture", async ({ page }) => {
  const { sheet, description } = await correctDescription(page, 'A cat bows.')
  await sheet.evaluate((dialog: HTMLDialogElement) => dialog.requestClose())
  await expect(question(page)).toBeVisible()
  await question(page).evaluate((dialog: HTMLDialogElement) => dialog.requestClose())
  await expect(question(page)).toBeHidden()
  await expect(description).toHaveValue('A cat bows.')
})

test('holding Escape asks once', async ({ page }) => {
  await correctDescription(page, 'A cat bows.')
  for (let repeat = 0; repeat < 4; repeat += 1) await page.keyboard.down('Escape')
  await expect(question(page)).toBeVisible()
  await page.keyboard.up('Escape')
})

test('cancelling an input method composition neither asks nor closes the drawer', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 768 })
  const { description } = await correctDescription(page, 'A cat bows.')
  const escape = (field: Locator, composing = {}) =>
    field.dispatchEvent('keydown', { key: 'Escape', bubbles: true, ...composing })
  // Safari has already ended the composition by then and tells only with the key code.
  const compositions = [{ isComposing: true }, { keyCode: 229 }]
  for (const composing of compositions) {
    await escape(description, composing)
    await expect(question(page)).toBeHidden()
  }
  await escape(description)
  await click('Discard changes')(question(page))
  await expect(page.locator('dialog')).toHaveCount(0)

  const drawer = page.getByRole('complementary')
  for (const composing of compositions) {
    await escape(drawer.getByLabel('Add a tag'), composing)
    await expect(drawer).toBeVisible()
  }
  await escape(drawer.getByLabel('Add a tag'))
  await expect(drawer).toBeHidden()
})

test('keeping the edits returns to them where typing left off', async ({ page }) => {
  const { description } = await correctDescription(page, 'A cat bows')
  await page.keyboard.press('Escape')
  await expect(question(page).getByRole('button', { name: 'Keep editing' })).toBeFocused()
  await question(page).getByText('They are not saved yet').click()
  await keepEditing(question(page))
  await expect(description).toBeFocused()
  await page.keyboard.type(' twice.')
  await expect(description).toHaveValue('A cat bows twice.')
})

test('a correction being saved asks until the server has it', async ({ page }) => {
  const { sheet, description } = await correctDescription(page, 'A cat bows.')
  const answer = await answerByHand(page, '/stickers/reviews/edit')
  const answerRefresh = await answerByHand(page, '/stickers/reviews')
  await click('Save as proposal')(sheet)
  await page.keyboard.press('Escape')
  await expect(question(page)).toBeVisible()
  await answer({ status: 503, json: { error: 'Down.' } })
  await expect(sheet.getByRole('alert')).toBeVisible()
  await expect(question(page)).toBeVisible()
  await keepEditing(question(page))
  await expect(description).toHaveValue('A cat bows.')

  await click('Save as proposal')(sheet)
  await page.keyboard.press('Escape')
  await expect(question(page)).toBeVisible()
  await answer({ json: job('j1', { sticker_id: 'cat', state: 'review' }) })
  // Nothing is left to lose, so the question goes away before the proposal has loaded.
  await expect(question(page)).toBeHidden()
  await expect(sheet.getByRole('button', { name: 'Saving…' })).toBeVisible()
  const saved = { ...proposal, candidate: analysis({ description: 'A cat bows.' }) }
  await answerRefresh({ json: [saved] })
  const review = page.getByRole('dialog', { name: 'Review analysis' })
  await expect(review).toContainText('Your corrections are saved as a proposal.')
  // An Enter meant for the question that went away decides nothing about the new proposal.
  const decisions: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/stickers/reviews/decide')) decisions.push(request.url())
  })
  await page.keyboard.press('Enter')
  await page.keyboard.press('Escape')
  await expect(review).toBeHidden()
  expect(decisions).toEqual([])
})

test('a saved correction stays on screen if its proposal fails to load', async ({ page }) => {
  const { sheet, description } = await correctDescription(page, 'A cat bows.')
  await fail(page, '/stickers/reviews')
  const answer = await answerByHand(page, '/stickers/reviews/edit')
  const saving = sheet.getByRole('button', { name: 'Saving…' })
  const accept = async () => {
    await expect(saving).toBeVisible()
    await answer({ json: job('j1', { sticker_id: 'cat', state: 'review' }) })
    await expect(saving).toBeHidden()
  }
  await click('Save as proposal')(sheet)
  await description.fill('A cat bows twice.')
  await accept()
  // The save did not include what was typed after it.
  await expect(description).toHaveValue('A cat bows twice.')
  await page.keyboard.press('Escape')
  await keepEditing(question(page))
  await click('Save as proposal')(sheet)
  await accept()
  await expect(description).toHaveValue('A cat bows twice.')
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
})

test('choices made while a save finishes are kept', async ({ page }) => {
  const { sheet } = await correctDescription(page, 'A yellow cat waves.')
  await page.route(api + '/stickers/reviews', (route) => route.fulfill({ json: [proposal] }))
  await page.route(api + '/stickers/reviews/edit', (route) =>
    route.fulfill({ json: job('j1', { sticker_id: 'cat', state: 'review' }) }),
  )
  const answerJobs = await answerByHand(page, '/jobs/sync')
  await click('Save as proposal')(sheet)
  // The proposal is here to review before the rest of the refresh ends the save.
  const review = page.getByRole('dialog', { name: 'Review analysis' })
  const field = review.getByRole('group', { name: 'Description', exact: true })
  await field.getByText('Current version', { exact: true }).click()
  await answerJobs({ json: { cursor: '1', reset: true, items: [] } })
  await expect(review).toContainText('Your corrections are saved as a proposal.')
  await expect(field.getByRole('radio', { name: 'Current version' })).toBeChecked()
})

test('a decision being sent asks until the server has it', async ({ page }) => {
  await mockDashboard(page)
  await page.route(api + '/stickers/reviews', (route) => route.fulfill({ json: [proposal] }))
  const answer = await answerByHand(page, '/stickers/reviews/decide')
  await page.goto(reviewLink)
  const sheet = page.getByRole('dialog', { name: 'Review analysis' })
  const field = sheet.getByRole('group', { name: 'Description', exact: true })
  await field.getByText('Current version', { exact: true }).click()
  const answerRefresh = await answerByHand(page, '/stickers/reviews')
  await click('Keep current version')(sheet)
  await page.keyboard.press('Escape')
  await expect(question(page)).toBeVisible()
  await answer({ json: job('j1', { sticker_id: 'cat', state: 'completed' }) })
  await expect(question(page)).toBeHidden()
  await expect(sheet.getByRole('button', { name: 'Keeping…' })).toBeVisible()
  await answerRefresh({ json: [] })
  await expect(sheet).toContainText('Kept the current version.')
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
})

test('closing the note editor asks only while the note is unsaved', async ({ page }) => {
  await mockDashboard(page)
  await page.goto('/#/collections?collection=daily')
  const editor = page.getByRole('dialog', { name: 'Analysis context' })
  const opener = page.getByRole('button', { name: 'Analysis context' })
  const note = editor.getByRole('textbox')
  await expectQuestion(editor, {
    ways: [pressEscape, click('Close')],
    open: () => opener.click(),
    edit: () => note.fill('Mochi waves.'),
    expectEdited: () => expect(note).toHaveValue('Mochi waves.'),
  })
})

test('saving a note leaves nothing to ask about until the next edit', async ({ page }) => {
  const server = await mockDashboard(page)
  await page.goto('/#/collections?collection=daily')
  const opener = page.getByRole('button', { name: 'Analysis context' })
  await opener.click()
  const editor = page.getByRole('dialog', { name: 'Analysis context' })
  const note = editor.getByRole('textbox')
  await note.fill('Mochi waves.')
  const answer = await answerByHand(page, '/collections/context')
  const answerRead = await answerByHand(page, '/collections')
  await click('Save')(editor)
  await page.keyboard.press('Escape')
  await expect(question(page)).toBeVisible()
  // The note is read once before the save and again after it.
  await answerRead({ json: server['/collections'] })
  await answer({ json: {} })
  await expect(question(page)).toBeHidden()
  await expect(editor.getByRole('button', { name: 'Saving…' })).toBeVisible()
  await answerRead({ json: [{ ...server['/collections'][0], context: 'Mochi waves.' }] })
  await expect(editor.getByRole('status')).toBeVisible()
  // The question that went away by itself does not come back with the next letter.
  await note.fill('Mochi waves back.')
  await expect(question(page)).toBeHidden()
  await note.fill('Mochi waves.')
  await page.keyboard.press('Escape')
  await expect(editor).toBeHidden()
  await expect(opener).toBeFocused()
})

test('the keyboard alone reaches both answers', async ({ page }) => {
  await mockDashboard(page)
  await page.goto('/#/collections?collection=daily')
  const opener = page.getByRole('button', { name: 'Analysis context' })
  await opener.focus()
  await page.keyboard.press('Enter')
  const editor = page.getByRole('dialog', { name: 'Analysis context' })
  const note = editor.getByRole('textbox')
  await expect(note).toHaveValue('Daily note')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expect(note).toBeFocused()
  await page.keyboard.press('End')
  await page.keyboard.type(', edited')
  await page.keyboard.press('Escape')
  const keep = question(page).getByRole('button', { name: 'Keep editing' })
  await expect(keep).toBeFocused()
  await page.keyboard.press('Enter')
  await expectAnswered(question(page))
  await expect(note).toBeFocused()
  await page.keyboard.type(' twice')
  await expect(note).toHaveValue('Daily note, edited twice')
  await page.keyboard.press('Escape')
  await expect(keep).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(question(page).getByRole('button', { name: 'Discard changes' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(editor).toBeHidden()
  await expect(opener).toBeFocused()
})

test.describe('on a phone in Traditional Chinese', () => {
  test.use({ locale: 'zh-TW', viewport: { width: 390, height: 844 } })

  test('the question fits the screen and holds its answers', async ({ page }) => {
    await mockDashboard(page)
    await page.goto(reviewLink)
    const sheet = page.getByRole('dialog', { name: '修正分析結果' })
    await click('修正描述')(sheet)
    await sheet.getByRole('textbox', { name: '你對描述的修正' }).fill('一隻貓鞠躬。')
    await click('關閉')(sheet)
    const asked = page.getByRole('dialog', { name: '要捨棄變更嗎？' })
    await expect(asked).toBeInViewport({ ratio: 1 })
    await expect(asked).toContainText('這些變更尚未儲存，捨棄後無法復原。')
    await keepEditing(asked, '繼續編輯')
    await expect(sheet.getByRole('button', { name: '關閉' })).toBeFocused()
    await page.keyboard.press('Escape')
    await click('捨棄變更')(asked)
    await expect(sheet).toBeHidden()
  })
})
