import type { Locator, Page } from '@playwright/test'
import { expect, stickers, test } from './test'

type Collection = { id: string; name: string }
type StickerSet = { name: string; stickers: string[] }
type Sticker = { id: string; digest: string }

const collectionId = async (page: Page, name: string) =>
  ((await (await page.request.get('/api/collections')).json()) as Collection[]).find(
    (collection) => collection.name === name,
  )!.id

// The stickers of a set in set order, as the picker lists them.
async function setStickers(page: Page, name: string) {
  const sets = (await (await page.request.get('/api/sets')).json()) as StickerSet[]
  const all = await stickers(page)
  return sets
    .find((set) => set.name === name)!
    .stickers.map((id) => all.find((sticker) => sticker.id === id)!)
}

async function withLettering(page: Page, lettering: string) {
  const all = await stickers(page)
  const rows = await Promise.all(
    all.map(async (sticker) => {
      const history = await (
        await page.request.post('/api/stickers/history', { data: { id: sticker.id } })
      ).json()
      return { sticker, text: history[0]?.data.text as string | undefined }
    }),
  )
  return rows.find((row) => row.text === lettering)!.sticker
}

const code = ({ digest }: Sticker) => digest.slice(0, 6)

// The artwork that stands for a card or a group comes before any other in it.
const photo = (within: Locator) => within.locator('img, video').first()
const artOf = ({ digest }: Sticker) => new RegExp(digest)

const main = (page: Page) => page.getByRole('main')
const card = (page: Page, name: string) =>
  main(page).getByRole('link', { name: new RegExp(`^${name}`) })
const title = (page: Page, name: string) =>
  main(page).getByRole('heading', { name, exact: true, level: 1 })
const group = (within: Page | Locator, name: string) =>
  within.getByRole('group', { name, exact: true })
const pickerOf = (page: Page, name: string) =>
  page.getByRole('dialog', { name: `Add stickers to “${name}”` })

async function createCollection(page: Page, name: string) {
  await page.goto('/#/collections')
  const form = page.getByRole('form', { name: 'New collection' })
  await form.getByLabel('Collection name').fill(name)
  await form.getByRole('button', { name: 'Create' }).click()
  await expect(title(page, name)).toBeVisible()
}

async function openCollection(page: Page, name: string) {
  await page.goto('/#/collections')
  await card(page, name).click()
  await expect(title(page, name)).toBeVisible()
}

async function openPicker(page: Page, name: string) {
  await page.getByRole('button', { name: 'Add stickers' }).click()
  const picker = pickerOf(page, name)
  await expect(picker).toBeVisible()
  return picker
}

test('set context can be corrected before assignment without starting analysis', async ({
  page,
}) => {
  const jobs = async () => (await page.request.get('/api/jobs')).json()
  const before = await jobs()
  await page.goto('/#/collections')
  const open = page.getByRole('button', { name: 'Analysis context' })
  const dialog = page.getByRole('dialog', { name: 'Analysis context' })
  const notes = dialog.getByRole('textbox', { name: /Characters and themes/ })
  const save = dialog.getByRole('button', { name: 'Save', exact: true })
  await open.click()
  await dialog.getByRole('combobox').selectOption({ label: 'Sticker set · Cats' })
  await expect(notes).toHaveValue('Recurring cartoon animals in Cats.')
  await expect(dialog).toContainText('Generated from this set')
  await notes.fill('A sleepy cat and its penguin friend.')
  await save.click()
  await expect(dialog).toContainText('Manually edited')
  await page.reload()
  await open.click()
  await dialog.getByRole('combobox').selectOption({ label: 'Sticker set · Cats' })
  await expect(notes).toHaveValue('A sleepy cat and its penguin friend.')
  await notes.clear()
  await save.click()
  await expect(dialog).toContainText('The next analysis will use the set name')
  expect(await jobs()).toEqual(before)
})

test('a new collection opens empty and takes a whole set and a single sticker', async ({
  page,
}) => {
  const cat = await withLettering(page, 'ごろごろ')
  const penguin = await withLettering(page, '謝謝你')
  await createCollection(page, 'Daily replies')
  await expect(title(page, 'Daily replies')).toBeFocused()
  await expect(page.getByText('This collection is empty')).toBeVisible()

  // Every set is chosen by its first sticker.
  const picker = await openPicker(page, 'Daily replies')
  const cats = group(picker, 'Cats')
  await expect(photo(cats)).toHaveAttribute('src', artOf(cat))
  await expect(cats).toContainText('0 of 1 included')
  await cats.getByRole('button', { name: 'Add set Cats' }).click()
  await expect(cats).toContainText('Following')
  await expect(cats).toContainText('1 of 1 included')

  // Independent stickers stay folded until opened, then each can be included on its own.
  const independent = group(picker, 'Independent stickers')
  await expect(independent.getByRole('button', { name: /^Add set/ })).toHaveCount(0)
  await expect(independent.getByRole('checkbox')).toHaveCount(0)
  await independent.getByRole('button', { name: /^Choose stickers/ }).click()
  const tile = independent.getByRole('checkbox', { name: code(penguin) })
  await expect(tile).not.toBeChecked()
  await tile.click()
  await expect(tile).toBeChecked()
  await picker.getByRole('button', { name: 'Done' }).click()

  // The page lists only what the collection draws from, set by set.
  await expect(main(page).getByText('2 stickers', { exact: true })).toBeVisible()
  await expect(main(page).getByRole('group')).toHaveCount(2)
  await expect(group(page, 'Cats')).toContainText('Following')
  await expect(photo(group(page, 'Cats'))).toHaveAttribute('src', artOf(cat))
  await expect(group(page, 'Independent stickers')).toContainText('1 of 1 included')

  // The shelf shows the collection by one of its stickers, with its size and analysis.
  await page.getByRole('link', { name: 'All collections' }).click()
  const daily = card(page, 'Daily replies')
  await expect(photo(daily)).toHaveAttribute('src', artOf(cat))
  await expect(daily).toContainText('1 sticker set')
  await expect(daily).toContainText('2 analyzed')

  // A duplicate name is refused with a clear message, and the shelf stays.
  await page.getByLabel('Collection name').fill('Daily replies')
  await page.getByRole('button', { name: 'Create' }).click()
  await expect(page.getByText('That name is already used.')).toBeVisible()
  await expect(daily).toBeVisible()
})

test('exclusions apply only to their own collection', async ({ page }) => {
  const cat = await withLettering(page, 'ごろごろ')
  const penguin = await withLettering(page, '謝謝你')
  await createCollection(page, 'Cats only')
  const picker = await openPicker(page, 'Cats only')
  await picker.getByRole('button', { name: 'Add set Cats' }).click()
  await expect(group(picker, 'Cats')).toContainText('Following')
  await picker.getByRole('button', { name: 'Done' }).click()

  // Collections that share a set keep different photos.
  await page.goto('/#/collections')
  await expect(photo(card(page, 'Cats only'))).toHaveAttribute('src', artOf(cat))
  await expect(photo(card(page, 'Daily replies'))).toHaveAttribute('src', artOf(penguin))

  await card(page, 'Cats only').click()
  const cats = group(page, 'Cats')
  const member = cats.getByRole('listitem').filter({ hasText: code(cat) })
  const exclude = member.getByRole('button', { name: `Exclude ${code(cat)}` })
  const restore = member.getByRole('button', { name: `Restore ${code(cat)}` })
  await expect(cats).toContainText('Also in Daily replies')
  await member.hover()
  await exclude.click()
  // The excluded sticker keeps its place in the set, faded, with a way back.
  await expect(cats).toContainText('0 of 1 included')
  await expect(member).toContainText('Excluded')
  await expect(restore).toBeFocused()
  await expect(main(page).getByText('0 stickers', { exact: true })).toBeVisible()

  // An empty collection has no photo. The other collection keeps the sticker and shows it again.
  await page.goto('/#/collections')
  await expect(card(page, 'Cats only')).toContainText('0 stickers')
  await expect(card(page, 'Cats only').locator('img, video')).toHaveCount(0)
  await expect(photo(card(page, 'Daily replies'))).toHaveAttribute('src', artOf(cat))
  await card(page, 'Daily replies').click()
  await expect(main(page).getByText('2 stickers', { exact: true })).toBeVisible()
  await expect(member).toBeVisible()
  await expect(member).not.toContainText('Excluded')
  await expect(cats).not.toContainText('Also in')

  // Restore inherited membership.
  await openCollection(page, 'Cats only')
  await restore.click()
  await expect(cats).toContainText('1 of 1 included')
  await exclude.click()
  await expect(cats).toContainText('0 of 1 included')
})

test('the library shows set and collection relationships', async ({ page }) => {
  const cat = await withLettering(page, 'ごろごろ')
  await page.goto('/#/library')
  // Collection, then sticker set, then sticker: the cat sits in Cats on the Daily replies page,
  // and Cats only, which excludes it, does not list it.
  const daily = page.getByRole('region', { name: 'Daily replies' })
  await expect(photo(daily)).toHaveAttribute('src', artOf(cat))
  await expect(
    daily
      .getByRole('list', { name: 'Cats' })
      .getByRole('listitem')
      .filter({ hasText: code(cat) }),
  ).toHaveCount(1)
  await expect(
    page
      .getByRole('region', { name: 'Cats only' })
      .getByRole('listitem')
      .filter({ hasText: code(cat) }),
  ).toHaveCount(0)
  await daily.getByRole('button', { name: new RegExp(code(cat)) }).click()
  const inspector = page.getByRole('complementary')
  await expect(inspector).toContainText('Daily replies')
  await expect(inspector).toContainText('Cats only')
  await expect(inspector).toContainText('excluded here')
  await inspector.getByRole('button', { name: 'Close' }).click()

  await page.getByRole('button', { name: /^Daily replies/ }).click()
  await expect(page.getByRole('region', { name: 'Cats only' })).toHaveCount(0)
  await page.getByRole('button', { name: /^Not in a collection/ }).click()
  await expect(daily).toHaveCount(0)
  await expect(
    page
      .getByRole('region', { name: 'Not in a collection' })
      .getByRole('listitem')
      .filter({ hasText: code(cat) }),
  ).toHaveCount(0)
})

test('a failed scope blocks membership edits until retry succeeds', async ({ page }) => {
  await page.route('**/api/scope', (route) => route.fulfill({ status: 500, body: '{}' }))
  // The collection still opens by its name, but neither its page nor the picker guesses.
  await openCollection(page, 'Daily replies')
  await expect(page.getByRole('alert')).toContainText('The API failed.')
  await expect(page.getByText('This collection is empty')).toHaveCount(0)
  await expect(main(page).getByRole('group')).toHaveCount(0)
  const picker = await openPicker(page, 'Daily replies')
  await expect(picker.getByRole('alert')).toContainText('The API failed.')
  await expect(picker.getByRole('group')).toHaveCount(0)
  await picker.getByRole('button', { name: 'Done' }).click()

  await page.unroute('**/api/scope')
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(main(page).getByText('2 stickers', { exact: true })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
  const cat = await withLettering(page, 'ごろごろ')
  const member = group(page, 'Cats')
    .getByRole('listitem')
    .filter({ hasText: code(cat) })
  await expect(member.getByRole('button', { name: `Exclude ${code(cat)}` })).toBeVisible()
})

test('collection context retains edits on failure and saves them only for that collection', async ({
  page,
}) => {
  await openCollection(page, 'Daily replies')
  await page.getByRole('button', { name: 'Analysis context' }).click()
  const dialog = page.getByRole('dialog')
  const notes = dialog.getByRole('textbox')
  const save = dialog.getByRole('button', { name: 'Save', exact: true })
  const text = 'Two friends exchanging greetings.'
  await notes.fill(text)
  await page.route('**/api/collections/context', (route) =>
    route.fulfill({ status: 500, json: {} }),
  )
  await save.click()
  await expect(dialog.getByRole('alert')).toContainText('The API failed.')
  await expect(notes).toHaveValue(text)
  await page.unroute('**/api/collections/context')
  await save.click()
  await expect(dialog.getByRole('status')).toHaveText('Context saved')
  await dialog.getByRole('combobox').selectOption({ label: 'Collection · Cats only' })
  await expect(notes).toHaveValue('')
  await page.reload()
  await page.getByRole('button', { name: 'Analysis context' }).click()
  await expect(notes).toHaveValue(text)
})

test('the sticker picker adds a whole set and keeps its exclusions', async ({ page }) => {
  await createCollection(page, 'Picks')
  // An exclusion left behind after the collection stopped following Motion.
  const [first, second] = await setStickers(page, 'Motion')
  await page.request.post('/api/collections/sticker', {
    data: {
      collectionId: await collectionId(page, 'Picks'),
      stickerId: first!.id,
      mode: 'exclude',
    },
  })

  const picker = await openPicker(page, 'Picks')
  await expect(picker.getByRole('status')).toHaveText('0 stickers in this collection')
  const motion = group(picker, 'Motion')
  await expect(motion).toContainText('0 of 4 included')
  // The set's first sticker stands for it, even while the collection excludes that sticker.
  await expect(photo(motion)).toHaveAttribute('src', artOf(first!))
  // The exclusion is announced before the set is added, and the set keeps it.
  const kept = motion.getByText(
    '1 excluded sticker stays out of this collection until you restore it.',
  )
  await expect(kept).toBeVisible()
  await motion.getByRole('button', { name: 'Add set Motion' }).click()
  await expect(motion).toContainText('Following')
  await expect(motion).toContainText('3 of 4 included')
  await expect(kept).toBeVisible()
  // The collection behind the picker updates with it. Its photo is never an excluded sticker.
  await expect(picker.getByRole('status')).toHaveText('3 stickers in this collection')
  await expect(main(page).getByText('3 stickers', { exact: true })).toBeVisible()
  await expect(photo(main(page).locator('header'))).toHaveAttribute('src', artOf(second!))

  await motion.getByRole('button', { name: /^Choose stickers/ }).click()
  const tile = motion.getByRole('checkbox', { name: code(first!) })
  await expect(tile).not.toBeChecked()
  await expect(tile).toContainText('Excluded')
  await tile.click()
  await expect(tile).toBeChecked()
  await expect(motion).toContainText('4 of 4 included')
  await expect(kept).toHaveCount(0)
  await expect(picker.getByRole('status')).toHaveText('4 stickers in this collection')
  await expect(main(page).getByText('4 stickers', { exact: true })).toBeVisible()

  // Done closes the picker and returns to Add stickers.
  await picker.getByRole('button', { name: 'Done' }).click()
  await expect(picker).toBeHidden()
  await expect(page.getByRole('button', { name: 'Add stickers' })).toBeFocused()
  await expect(group(page, 'Motion')).toContainText('Following')
  await expect(group(page, 'Motion')).toContainText('4 of 4 included')
})

test('the sticker picker adds a single sticker and takes it out again', async ({ page }) => {
  const penguin = await withLettering(page, '謝謝你')
  await openCollection(page, 'Picks')
  const picker = await openPicker(page, 'Picks')
  const independent = group(picker, 'Independent stickers')
  await independent.getByRole('button', { name: /^Choose stickers/ }).click()
  const tile = independent.getByRole('checkbox', { name: code(penguin) })
  await tile.click()
  await expect(tile).toBeChecked()
  await expect(picker.getByRole('status')).toHaveText('5 stickers in this collection')
  // The tile keeps focus, so the keyboard can take the sticker straight out and back in.
  await page.keyboard.press('Space')
  await expect(tile).not.toBeChecked()
  await expect(picker.getByRole('status')).toHaveText('4 stickers in this collection')
  await page.keyboard.press('Space')
  await expect(tile).toBeChecked()

  // Escape closes the picker too. The collection lists the sticker as a direct member.
  await page.keyboard.press('Escape')
  await expect(picker).toBeHidden()
  const direct = group(page, 'Independent stickers')
  await expect(direct.getByRole('listitem')).toHaveCount(1)
  await direct.getByRole('listitem').hover()
  await direct.getByRole('button', { name: `Remove ${code(penguin)}` }).click()
  // Its group leaves with it, and focus returns to the name of the collection.
  await expect(direct).toHaveCount(0)
  await expect(main(page).getByText('4 stickers', { exact: true })).toBeVisible()
  await expect(title(page, 'Picks')).toBeFocused()
})

test('a set can be unfollowed and followed again from its row', async ({ page }) => {
  const [, second] = await setStickers(page, 'Motion')
  await openCollection(page, 'Picks')
  const motion = group(page, 'Motion')
  // A set with no sticker chosen on its own leaves the page once it is not followed.
  await motion.getByRole('button', { name: 'Unfollow Motion' }).click()
  await expect(motion).toHaveCount(0)
  await expect(page.getByText('This collection is empty')).toBeVisible()
  await expect(title(page, 'Picks')).toBeFocused()

  // One chosen sticker brings the set back on its own, and Follow adds the rest.
  const picker = await openPicker(page, 'Picks')
  const choices = group(picker, 'Motion')
  await choices.getByRole('button', { name: /^Choose stickers/ }).click()
  await choices.getByRole('checkbox', { name: code(second!) }).click()
  await expect(choices).toContainText('1 of 4 included')
  await picker.getByRole('button', { name: 'Done' }).click()
  await expect(motion).not.toContainText('Following')
  await expect(motion.getByRole('listitem')).toHaveCount(1)
  await motion.getByRole('button', { name: 'Follow Motion', exact: true }).click()
  await expect(motion).toContainText('Following')
  await expect(motion.getByRole('listitem')).toHaveCount(4)

  // Folding a set keeps its row.
  await motion.getByRole('button', { name: 'Hide stickers Motion' }).click()
  await expect(motion.getByRole('listitem')).toHaveCount(0)
  await expect(motion).toContainText('4 of 4 included')
})
