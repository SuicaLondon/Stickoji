import type { Page } from '@playwright/test'
import { binding, sticker } from '../src/testing/fixtures'
import { fail, hold, mockDashboard, refocus } from './mock-api'
import { api, expect, test } from './test'

const signedIn = { mode: 'telegram', account: { userId: '456', role: 'admin' } }

// Another tab makes this one check its session, which hides the dashboard until the returned
// function runs.
async function recheck(page: Page) {
  const finish = await hold(page, '/auth/session')
  await page.evaluate(() => new BroadcastChannel('stickoji:session').postMessage('check'))
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden()
  return finish
}

const notes = [
  { path: '/collections', name: 'collection note', option: 'Collection · Daily replies' },
  { path: '/sets', name: 'sticker set note', option: 'Sticker set · Cats' },
] as const

type Note = (typeof notes)[number]

// Opens a note in the editor. Changing `record` acts as another admin, and a save replaces the
// whole note, as in the API.
async function openNote(page: Page, { path, option }: Note = notes[0], session?: unknown) {
  const server = await mockDashboard(page)
  if (session) server['/auth/session'] = session
  const [record] = server[path]
  await page.route(api + path + '/context', (route) => {
    record.context = route.request().postDataJSON().context
    return route.fulfill({ json: { ok: true } })
  })
  await page.goto('/#/collections?collection=daily')
  await page.getByRole('button', { name: 'Analysis context' }).click()
  const editor = page.getByRole('dialog', { name: 'Analysis context' })
  const target = editor.getByRole('combobox')
  await target.selectOption(option)
  const button = (name: string) => editor.getByRole('button', { name, exact: true })
  const text = editor.getByRole('textbox')
  await expect(text).toHaveValue(record.context!)
  // The editor is still loading. A test's own refresh must not join that read.
  await refocus(page, path)
  return {
    server,
    record,
    target,
    text,
    save: button('Save'),
    saved: editor.getByText('Context saved'),
    question: editor.getByText('Characters and themes also changed somewhere else'),
    keepMine: button('Keep my version'),
    takeSaved: button('Use the saved version'),
    error: editor.getByRole('alert'),
  }
}

for (const note of notes) {
  test(`a ${note.name} that changed elsewhere is replaced only once you choose to`, async ({
    page,
  }) => {
    const { record, text, save, saved, question, keepMine } = await openNote(page, note)
    await text.fill('Mine')
    record.context = 'Theirs'
    await save.click()
    await expect(question).toBeVisible()
    expect(record.context).toBe('Theirs')
    await expect(text).toHaveValue('Mine')
    await keepMine.click()
    await expect(saved).toBeVisible()
    await expect(question).toBeHidden()
    expect(record.context).toBe('Mine')
  })
}

for (const note of notes) {
  test(`a ${note.name} asks as soon as a refresh brings the other change`, async ({ page }) => {
    const { record, text, save, saved, question, takeSaved } = await openNote(page, note)
    await text.fill('Mine')
    record.context = 'Theirs'
    await refocus(page, note.path)
    await expect(question).toBeVisible()
    await expect(save).toHaveAttribute('aria-disabled', 'true')
    await expect(save).toHaveAttribute('title', 'Choose which version to keep first.')
    await save.press('Enter')
    await expect(text).toHaveValue('Mine')
    await takeSaved.click()
    await expect(question).toBeHidden()
    await expect(text).toHaveValue('Theirs')
    await expect(save).toBeDisabled()
    await expect(saved).toBeHidden()
    expect(record.context).toBe('Theirs')
  })
}

test('the question about a note comes into view in a low window', async ({ page }) => {
  await page.setViewportSize({ width: 740, height: 320 })
  const { record, text, save, keepMine, takeSaved } = await openNote(page)
  await text.fill('Mine')
  record.context = 'Theirs'
  await save.click()
  for (const answer of [keepMine, takeSaved]) await expect(answer).toBeInViewport({ ratio: 1 })
})

test('keeping your note asks again when it changed once more', async ({ page }) => {
  const { record, text, save, saved, question, keepMine } = await openNote(page)
  await text.fill('Mine')
  record.context = 'Theirs'
  await save.click()
  await expect(keepMine).toBeEnabled()
  record.context = 'Theirs again'
  const read = page.waitForResponse(api + '/collections')
  await keepMine.click()
  await read
  await expect(keepMine).toBeEnabled()
  await expect(question).toBeVisible()
  expect(record.context).toBe('Theirs again')
  await keepMine.click()
  await expect(saved).toBeVisible()
  expect(record.context).toBe('Mine')
})

test('typing back to the text a note started from does not answer the question', async ({
  page,
}) => {
  const { record, text, save, question } = await openNote(page)
  await text.fill('Daily notes')
  record.context = 'Theirs'
  await refocus(page, '/collections')
  await expect(question).toBeVisible()
  await text.press('Backspace')
  await expect(text).toHaveValue('Daily note')
  await expect(question).toBeVisible()
  await text.pressSequentially('book')
  await expect(text).toHaveValue('Daily notebook')
  await expect(question).toBeVisible()
  await save.press('Enter')
  expect(record.context).toBe('Theirs')
})

test('keeping your note saves it when the other change was taken back', async ({ page }) => {
  const { record, text, save, saved, keepMine } = await openNote(page)
  await text.fill('Mine')
  record.context = 'Theirs'
  await save.click()
  await expect(keepMine).toBeEnabled()
  record.context = 'Daily note'
  await keepMine.click()
  await expect(saved).toBeVisible()
  expect(record.context).toBe('Mine')
})

test('a failed read before the save replaces nothing and keeps your note', async ({ page }) => {
  const { record, text, save, saved, question, keepMine, error } = await openNote(page)
  await text.fill('Mine')
  record.context = 'Theirs'
  const outage = await fail(page, '/collections')
  await save.click()
  await expect(error).toBeVisible()
  await expect(save).toBeEnabled()
  await expect(text).toHaveValue('Mine')
  expect(record.context).toBe('Theirs')

  await outage.dispose()
  await save.click()
  await expect(question).toBeVisible()
  await expect(error).toBeHidden()
  await keepMine.click()
  await expect(saved).toBeVisible()
  expect(record.context).toBe('Mine')
})

test('a refused save keeps your note and the question about it', async ({ page }) => {
  const { record, text, save, question, keepMine, error } = await openNote(page)
  await text.fill('Mine')
  record.context = 'Theirs'
  await save.click()
  await expect(keepMine).toBeEnabled()
  await fail(page, '/collections/context')
  await keepMine.click()
  await expect(error).toBeVisible()
  await expect(question).toBeVisible()
  await expect(text).toHaveValue('Mine')
  expect(record.context).toBe('Theirs')
})

test('a note whose set was deleted elsewhere is not saved onto another record', async ({
  page,
}) => {
  const { server, target, text, save, error } = await openNote(page, notes[1])
  const [daily] = server['/collections']
  await page.route(api + '/collections/context', (route) => {
    daily.context = route.request().postDataJSON().context
    return route.fulfill({ json: { ok: true } })
  })
  await text.fill('Mine')
  server['/sets'].pop()
  await fail(page, '/sets/context', 404)
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const read = page.waitForResponse(api + '/sets')
    await save.click()
    await read
    await expect(error).toContainText('no longer exists')
    await expect(save).toBeEnabled()
    await expect(text).toHaveValue('Mine')
    await expect(target.locator('option:checked')).toHaveText('Sticker set · Cats')
  }
  expect(daily.context).toBe('Daily note')
})

for (const [when, note] of [
  ['you changed back', 'Daily note'],
  ['someone else changed the same way', 'Same'],
]) {
  test(`a note ${when} follows the next change made elsewhere`, async ({ page }) => {
    const { record, text, save, question } = await openNote(page)
    await text.fill('Mine')
    await text.fill(note)
    record.context = note
    await refocus(page, '/collections')
    await expect(save).toBeDisabled()
    // Writing on from there clashes with nothing.
    await text.fill(note + ' and more')
    await expect(save).toBeEnabled()
    await text.fill(note)
    record.context = 'Theirs'
    await refocus(page, '/collections')
    await expect(text).toHaveValue('Theirs')
    await expect(question).toBeHidden()
    await expect(save).toBeDisabled()
  })
}

test('a session check during the read before a save loses neither note', async ({ page }) => {
  const { record, text, save, question } = await openNote(page, notes[0], signedIn)
  await text.fill('Mine')
  record.context = 'Theirs'
  const read = await hold(page, '/collections')
  const reading = page.waitForRequest(api + '/collections')
  await save.click()
  await reading
  const finish = await recheck(page)
  const answered = page.waitForResponse(api + '/collections')
  read()
  await answered
  finish()
  await expect(question).toBeVisible()
  await expect(text).toHaveValue('Mine')
  expect(record.context).toBe('Theirs')
})

test('a note accepted during a session check is no longer your edit', async ({ page }) => {
  const { record, text, save, question } = await openNote(page, notes[0], signedIn)
  await text.fill('Mine ')
  const accept = await hold(page, '/collections/context')
  const posted = page.waitForRequest(api + '/collections/context')
  await save.click()
  await posted
  const finish = await recheck(page)
  const accepted = page.waitForResponse(api + '/collections/context')
  accept()
  await accepted
  finish()
  await expect(save).toBeDisabled()
  await expect(text).toHaveValue('Mine')
  record.context = 'Theirs'
  await refocus(page, '/collections')
  await expect(text).toHaveValue('Theirs')
  await expect(question).toBeHidden()
})

test('a choice being saved can no longer be changed', async ({ page }) => {
  const { record, text, save, saved, keepMine, takeSaved } = await openNote(page)
  await text.fill('Mine')
  record.context = 'Theirs'
  await save.click()
  await expect(keepMine).toBeEnabled()
  const accept = await hold(page, '/collections/context')
  await keepMine.press('Enter')
  await expect(keepMine).toHaveAttribute('aria-busy', 'true')
  await expect(keepMine).toBeFocused()
  await expect(takeSaved).toBeDisabled()
  await expect(takeSaved).toHaveAttribute('title', 'Saving…')
  accept()
  await expect(saved).toBeVisible()
  await expect(text).toHaveValue('Mine')
})

// Opens a character's only variant in its form. Changing `record` acts as another admin, and a
// save replaces every field, as in the API.
async function openVariant(page: Page, session?: unknown) {
  const server = await mockDashboard(page)
  if (session) server['/auth/session'] = session
  const record = {
    id: 'tabby',
    characterId: 'mochi',
    name: 'Tabby suit',
    aliases: ['Ginger'],
    visualFeatures: 'Striped hood',
    costume: false,
    avatarStickerId: 'dog',
  }
  server['/characters'][0].variants = [record]
  await page.route(api + '/characters/variants', (route) =>
    route.fulfill({ json: Object.assign(record, route.request().postDataJSON()) }),
  )
  await page.goto('/#/characters?character=mochi')
  const section = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Variants' }) })
  await section.getByRole('button', { name: 'Edit', exact: true }).click()
  // The page is still loading. A test's own refresh must not join that read.
  await refocus(page, '/characters')
  const button = (name: string) => section.getByRole('button', { name, exact: true })
  return {
    server,
    record,
    name: section.getByLabel('Name'),
    aliases: section.getByLabel('Aliases'),
    features: section.getByLabel('Visual features'),
    costume: section.getByLabel('Costume'),
    waiting: [
      section.getByLabel('Costume'),
      ...['Choose sticker', 'Remove avatar', 'Delete variant', 'Cancel'].map(button),
    ],
    save: button('Save'),
    edit: button('Edit'),
    question: section.getByText('Name also changed somewhere else'),
    keepMine: button('Keep my version'),
    takeSaved: button('Use the saved version'),
    error: section.getByRole('alert'),
  }
}

const scrolled = (page: Page) => page.getByRole('main').evaluate((main) => main.scrollTop)
const scrollUp = (page: Page) => page.getByRole('main').evaluate((main) => main.scrollTo(0, 0))

for (const when of ['before', 'after']) {
  test(`saving a variant ${when} a refresh keeps fields that changed elsewhere`, async ({
    page,
  }) => {
    const { record, name, aliases, costume, save, edit } = await openVariant(page)
    await name.fill('Tiger suit')
    Object.assign(record, { aliases: ['Ginger', 'Striped'], costume: true, avatarStickerId: 'cat' })
    if (when === 'after') {
      await refocus(page, '/characters')
      await expect(aliases).toHaveValue('Ginger, Striped')
      await expect(costume).toBeChecked()
      await expect(name).toHaveValue('Tiger suit')
    }
    await save.click()
    await expect(edit).toBeVisible()
    expect(record).toMatchObject({
      name: 'Tiger suit',
      aliases: ['Ginger', 'Striped'],
      visualFeatures: 'Striped hood',
      costume: true,
      avatarStickerId: 'cat',
    })
  })
}

test('a variant field changed on both sides is replaced only once you choose to', async ({
  page,
}) => {
  const { record, name, edit, question, keepMine, takeSaved } = await openVariant(page)
  await name.fill('Tiger suit')
  Object.assign(record, { name: 'Lion suit', aliases: ['Striped'] })
  await name.press('Enter')
  await expect(question).toBeVisible()
  // The answers start below the visible page. Focus stays, so another Enter gives none of them.
  for (const answer of [keepMine, takeSaved]) await expect(answer).toBeInViewport({ ratio: 1 })
  await expect(name).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(name).toHaveValue('Tiger suit')
  expect(record.name).toBe('Lion suit')
  await keepMine.click()
  await expect(edit).toBeVisible()
  expect(record).toMatchObject({ name: 'Tiger suit', aliases: ['Striped'] })
})

test('a variant asks as soon as a refresh brings the other change', async ({ page }) => {
  const { record, name, features, save, edit, question, keepMine, takeSaved, error } =
    await openVariant(page)
  await name.fill('Tiger suit')
  await features.fill('Orange hood')
  record.name = 'Lion suit'
  const before = await scrolled(page)
  await refocus(page, '/characters')
  await expect(question).toBeVisible()
  expect(await scrolled(page)).toBe(before)
  // Enter presses Save, which waits below the visible page, right under the answers.
  await name.press('Enter')
  for (const answer of [keepMine, takeSaved]) await expect(answer).toBeInViewport({ ratio: 1 })
  await expect(save).toHaveAttribute('title', 'Choose which version to keep first.')
  await expect(name).toBeFocused()
  const outage = await fail(page, '/characters/variants')
  await keepMine.click()
  await expect(error).toBeVisible()
  await outage.dispose()
  await takeSaved.click()
  await expect(question).toBeHidden()
  await expect(error).toBeHidden()
  await expect(name).toHaveValue('Lion suit')
  await expect(features).toHaveValue('Orange hood')
  expect(record.visualFeatures).toBe('Striped hood')
  await save.click()
  await expect(edit).toBeVisible()
  expect(record).toMatchObject({ name: 'Lion suit', visualFeatures: 'Orange hood' })
})

test('keeping your variant asks again when it changed once more', async ({ page }) => {
  const { record, name, save, edit, question, keepMine } = await openVariant(page)
  await name.fill('Tiger suit')
  record.name = 'Lion suit'
  await save.click()
  await expect(keepMine).toBeEnabled()
  record.name = 'Panther suit'
  const read = await hold(page, '/characters')
  await keepMine.click()
  await scrollUp(page)
  await expect(keepMine).not.toBeInViewport()
  read()
  await expect(keepMine).toBeEnabled()
  await expect(question).toBeVisible()
  await expect(keepMine).toBeInViewport({ ratio: 1 })
  expect(record.name).toBe('Panther suit')
  await keepMine.click()
  await expect(edit).toBeVisible()
  expect(record.name).toBe('Tiger suit')
})

test('typing back to the text a variant started from does not answer the question', async ({
  page,
}) => {
  const { record, name, save, question, takeSaved } = await openVariant(page)
  await name.fill('Tabby suits')
  record.name = 'Lion suit'
  await refocus(page, '/characters')
  await expect(question).toBeVisible()
  await name.press('Backspace')
  await expect(name).toHaveValue('Tabby suit')
  await expect(question).toBeVisible()
  await name.pressSequentially('case')
  await expect(name).toHaveValue('Tabby suitcase')
  await expect(question).toBeVisible()
  await save.press('Enter')
  expect(record.name).toBe('Lion suit')
  await takeSaved.click()
  await expect(name).toHaveValue('Lion suit')
})

test('keeping your variant saves it when the other change was taken back', async ({ page }) => {
  const { record, name, save, edit, keepMine } = await openVariant(page)
  await name.fill('Tiger suit')
  record.name = 'Lion suit'
  await save.click()
  await expect(keepMine).toBeEnabled()
  record.name = 'Tabby suit'
  await keepMine.click()
  await expect(edit).toBeVisible()
  expect(record.name).toBe('Tiger suit')
})

test('a variant takes no edits while it saves', async ({ page }) => {
  const { record, name, aliases, features, waiting, save, edit } = await openVariant(page)
  await name.fill('Tiger suit')
  const read = await hold(page, '/characters')
  await name.press('Enter')
  await expect(save).toHaveCount(0)
  await expect(name).toBeFocused()
  for (const field of [name, aliases, features]) await expect(field).not.toBeEditable()
  await features.pressSequentially('Late')
  await expect(features).toHaveValue('Striped hood')
  for (const control of waiting) {
    await expect(control).toHaveAttribute('title', 'Saving…')
    await expect(control).toHaveCSS('opacity', '0.6')
    await control.press('Space')
    await expect(control).toBeFocused()
  }
  await expect(page.getByRole('dialog')).toHaveCount(0)
  read()
  await expect(edit).toBeVisible()
  expect(record).toMatchObject({
    name: 'Tiger suit',
    visualFeatures: 'Striped hood',
    costume: false,
    avatarStickerId: 'dog',
  })
})

test('a failed read or save leaves a variant as it is and keeps your edits', async ({ page }) => {
  const { record, name, aliases, save, edit, error } = await openVariant(page)
  await name.fill('Tiger suit')
  record.aliases = ['Striped']
  for (const path of ['/characters', '/characters/variants']) {
    const outage = await fail(page, path)
    const refused = page.waitForResponse(api + path)
    await save.click()
    await refused
    await expect(error).toBeVisible()
    await expect(save).toBeEnabled()
    await expect(name).toHaveValue('Tiger suit')
    expect(record).toMatchObject({ name: 'Tabby suit', aliases: ['Striped'] })
    await outage.dispose()
  }
  await expect(aliases).toHaveValue('Striped')
  await save.click()
  await expect(edit).toBeVisible()
  expect(record).toMatchObject({ name: 'Tiger suit', aliases: ['Striped'] })
})

test('a session check during the read before a save loses neither variant', async ({ page }) => {
  const { record, name, save, question } = await openVariant(page, signedIn)
  await name.fill('Tiger suit')
  record.name = 'Lion suit'
  const read = await hold(page, '/characters')
  const reading = page.waitForRequest(api + '/characters')
  await save.click()
  await reading
  const finish = await recheck(page)
  const answered = page.waitForResponse(api + '/characters')
  read()
  await answered
  finish()
  await expect(question).toBeVisible()
  await expect(name).toHaveValue('Tiger suit')
  expect(record.name).toBe('Lion suit')
})

test('a session check does not bring the question into view again', async ({ page }) => {
  const { record, name, keepMine } = await openVariant(page, signedIn)
  await name.fill('Tiger suit')
  record.name = 'Lion suit'
  await name.press('Enter')
  await expect(keepMine).toBeInViewport({ ratio: 1 })
  await scrollUp(page)
  const finish = await recheck(page)
  finish()
  await expect(name).toBeInViewport()
  // Effects run a moment after the page is back.
  await page.waitForTimeout(100)
  expect(await scrolled(page)).toBe(0)
})

test('a variant accepted during a session check closes its form', async ({ page }) => {
  const { name, save, edit } = await openVariant(page, signedIn)
  await name.fill('Tiger suit')
  const accept = await hold(page, '/characters/variants')
  const posted = page.waitForRequest(api + '/characters/variants')
  await save.click()
  await posted
  const finish = await recheck(page)
  const accepted = page.waitForResponse(api + '/characters/variants')
  accept()
  await accepted
  finish()
  await expect(edit).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Tiger suit' })).toBeVisible()
})

// Opens a character's profile in its form. Changing `record` acts as another admin, and a save
// replaces only the fields it sends, as in the API.
async function openProfile(page: Page, session?: unknown) {
  const server = await mockDashboard(page)
  if (session) server['/auth/session'] = session
  const [record] = server['/characters']
  await page.route(api + '/characters/update', (route) =>
    route.fulfill({ json: Object.assign(record, route.request().postDataJSON()) }),
  )
  await page.goto('/#/characters?character=mochi&edit=profile')
  const main = page.getByRole('main')
  const name = main.getByRole('textbox', { name: 'Name' })
  await expect(name).toHaveValue('Mochi')
  // The page is still loading. A test's own refresh must not join that read.
  await refocus(page, '/characters')
  const button = (label: string) => main.getByRole('button', { name: label, exact: true })
  return {
    server,
    record,
    name,
    save: button('Save changes'),
    edit: main.getByRole('link', { name: 'Edit profile' }),
    question: main.getByText('Name also changed somewhere else'),
    keepMine: button('Keep my version'),
    takeSaved: button('Use the saved version'),
    error: main.getByRole('alert'),
  }
}

test('a profile field changed on both sides is replaced only once you choose to', async ({
  page,
}) => {
  const { record, name, edit, question, keepMine, takeSaved } = await openProfile(page)
  await name.fill('Mine')
  Object.assign(record, { name: 'Theirs', species: 'Rabbit', aliases: ['Momo'] })
  await name.press('Enter')
  await expect(question).toBeVisible()
  // The answers start below the visible page. Focus stays, so another Enter gives none of them.
  for (const answer of [keepMine, takeSaved]) await expect(answer).toBeInViewport({ ratio: 1 })
  await expect(name).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(name).toHaveValue('Mine')
  expect(record.name).toBe('Theirs')
  await keepMine.click()
  await expect(edit).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(record).toMatchObject({ name: 'Mine', species: 'Rabbit', aliases: ['Momo'] })
})

test('keeping your profile asks again only when it changed once more', async ({ page }) => {
  const { record, name, save, edit, question, keepMine } = await openProfile(page)
  await name.fill('Mine')
  record.name = 'Theirs'
  await save.click()
  await expect(keepMine).toBeEnabled()
  record.name = 'Theirs again'
  const read = await hold(page, '/characters')
  await keepMine.click()
  await expect(keepMine).toHaveAttribute('aria-busy', 'true')
  read()
  await expect(keepMine).toBeEnabled()
  await expect(question).toBeVisible()
  expect(record.name).toBe('Theirs again')
  // The other admin takes it back.
  record.name = 'Mochi'
  await keepMine.click()
  await expect(edit).toBeVisible()
  expect(record.name).toBe('Mine')
})

test('typing back to the text a profile started from does not answer the question', async ({
  page,
}) => {
  const { record, name, save, question, takeSaved } = await openProfile(page)
  await name.fill('Mochis')
  record.name = 'Theirs'
  await refocus(page, '/characters')
  await expect(question).toBeVisible()
  await name.press('Backspace')
  await expect(name).toHaveValue('Mochi')
  await expect(question).toBeVisible()
  // Save waits for the answer, and Enter leads to it.
  await name.press('Enter')
  await expect(takeSaved).toBeInViewport({ ratio: 1 })
  await name.pressSequentially(' Mouse')
  await expect(name).toHaveValue('Mochi Mouse')
  await expect(question).toBeVisible()
  expect(record.name).toBe('Theirs')
  await takeSaved.click()
  await expect(name).toHaveValue('Theirs')
  await expect(save).toBeDisabled()
  // Writing on from there clashes with nothing.
  await name.fill('Theirs too')
  await expect(save).toBeEnabled()
  await expect(question).toBeHidden()
})

test('keeping the text a profile started from saves it again', async ({ page }) => {
  const { record, name, edit, question, keepMine } = await openProfile(page)
  await name.fill('Mochis')
  Object.assign(record, { name: 'Theirs', species: 'Rabbit' })
  await refocus(page, '/characters')
  await expect(question).toBeVisible()
  await name.press('Backspace')
  await expect(name).toHaveValue('Mochi')
  await keepMine.click()
  await expect(edit).toBeVisible()
  expect(record).toMatchObject({ name: 'Mochi', species: 'Rabbit' })
})

test('a failed read or save leaves a profile as it is and keeps your edits', async ({ page }) => {
  const { record, name, save, edit, error } = await openProfile(page)
  await name.fill('Mine')
  record.species = 'Rabbit'
  for (const path of ['/characters', '/characters/update']) {
    const outage = await fail(page, path)
    const refused = page.waitForResponse(api + path)
    await save.click()
    await refused
    await expect(error).toBeVisible()
    await expect(save).toBeEnabled()
    await expect(name).toHaveValue('Mine')
    expect(record).toMatchObject({ name: 'Mochi', species: 'Rabbit' })
    await outage.dispose()
  }
  await save.click()
  await expect(edit).toBeVisible()
  expect(record).toMatchObject({ name: 'Mine', species: 'Rabbit' })
})

// The pickers that fill a field of a form. Each opens with the cat, and another admin saves
// something else before the choice is confirmed.
const avatar = {
  field: 'avatarStickerId',
  button: 'Choose sticker',
  title: 'Choose the avatar',
  role: 'radio',
  label: 'Avatar',
  opened: 'cat',
  theirs: null,
  both: 'dog',
  mine: 'owl',
  // Choices that differ from both, and what turns them into the other admin's version.
  first: ['owldig'],
  remove: 'Remove avatar',
  next: 'dogdig',
} as const
const pickers = [
  {
    name: 'the references of a profile',
    open: openProfile,
    field: 'referenceStickerIds',
    button: 'Choose stickers',
    title: 'Choose reference stickers',
    role: 'checkbox',
    label: 'Reference stickers',
    opened: ['cat'],
    theirs: ['cat', 'dog'],
    both: ['cat', 'dog'],
    mine: ['cat', 'owl'],
    first: ['dogdig', 'owldig'],
    remove: 'Remove owldig',
    next: 'owldig',
  },
  { name: 'the avatar of a profile', open: openProfile, ...avatar },
  { name: 'the avatar of a variant', open: openVariant, ...avatar },
] as const

async function openPicker(page: Page, picker: (typeof pickers)[number]) {
  const form = await picker.open(page)
  form.server['/stickers'].push(sticker('owl'))
  const dialog = page.getByRole('dialog', { name: picker.title })
  const open = () => page.getByRole('button', { name: picker.button, exact: true }).click()
  // Acts as another admin, then refreshes the form. It counts its references, and only an avatar
  // that is set can be removed.
  async function change(value: string | readonly string[] | null) {
    Object.assign(form.record, { [picker.field]: value })
    await refocus(page, '/characters')
    if (picker.role === 'checkbox')
      await expect(page.getByText(`${value?.length} of 8`, { exact: true })).toBeVisible()
    else await expect(page.getByText('Remove avatar')).toHaveCount(Number(value !== null))
  }
  await change(picker.opened)
  await open()
  return {
    ...form,
    open,
    change,
    choose: (name: string) => dialog.getByRole(picker.role, { name }).click(),
    async confirm() {
      await dialog.getByRole('button', { name: /^Use / }).click()
      await expect(dialog).toBeHidden()
    },
    question: page.getByText(picker.label + ' also changed somewhere else'),
    saved: () => new Map<string, unknown>(Object.entries(form.record)).get(picker.field),
  }
}

for (const picker of pickers) {
  test(`confirming ${picker.name} unchanged keeps what was saved elsewhere`, async ({ page }) => {
    const { name, save, edit, question, change, confirm, saved } = await openPicker(page, picker)
    await change(picker.theirs)
    await confirm()
    await expect(question).toBeHidden()
    await name.fill('Mine')
    await save.click()
    await expect(edit).toBeVisible()
    expect(saved()).toEqual(picker.theirs)
  })

  test(`choosing ${picker.name} asks before it replaces what was saved elsewhere`, async ({
    page,
  }) => {
    const form = await openPicker(page, picker)
    const { question, change, choose, confirm, saved } = form
    await choose('owldig')
    await change(picker.theirs)
    await confirm()
    await expect(question).toBeVisible()
    await form.takeSaved.click()
    await expect(question).toBeHidden()

    await change(picker.opened)
    await form.open()
    await choose('owldig')
    await change(picker.theirs)
    await confirm()
    await expect(question).toBeVisible()
    expect(saved()).toEqual(picker.theirs)
    await form.keepMine.click()
    await expect(form.edit).toBeVisible()
    expect(saved()).toEqual(picker.mine)
  })

  test(`choosing ${picker.name} again asks nothing when nobody else saved`, async ({ page }) => {
    const form = await openPicker(page, picker)
    await form.choose('dogdig')
    await form.confirm()
    await form.open()
    if (picker.role === 'checkbox') await form.choose('dogdig')
    await form.choose('owldig')
    await form.confirm()
    await expect(form.question).toBeHidden()
    await form.save.click()
    await expect(form.edit).toBeVisible()
    expect(form.saved()).toEqual(picker.mine)
  })

  test(`choosing ${picker.name} as another admin did makes that the start of the next edit`, async ({
    page,
  }) => {
    const { record, open, question, change, choose, confirm } = await openPicker(page, picker)
    await change(picker.both)
    await choose('dogdig')
    await confirm()
    await open()
    await choose('owldig')
    await confirm()
    await expect(question).toBeHidden()
    // The other admin takes it back.
    Object.assign(record, { [picker.field]: picker.opened })
    await refocus(page, '/characters')
    await expect(question).toBeVisible()
  })

  test(`choosing ${picker.name} after going back to the other version starts from that one`, async ({
    page,
  }) => {
    const { record, open, question, change, choose, confirm } = await openPicker(page, picker)
    for (const name of picker.first) await choose(name)
    await confirm()
    Object.assign(record, { [picker.field]: picker.theirs })
    await refocus(page, '/characters')
    await expect(question).toBeVisible()
    await page.getByRole('button', { name: picker.remove, exact: true }).click()
    await expect(question).toBeHidden()

    await open()
    await change(picker.opened)
    await choose(picker.next)
    await confirm()
    await expect(question).toBeVisible()
  })
}

test('Save keeps focus while a saved profile refreshes', async ({ page }) => {
  const { name, save, edit } = await openProfile(page)
  const refreshed = await hold(page, '/characters/bindings')
  await name.fill('Mine')
  await save.press('Enter')
  // The form shows what is saved now, and one list is still on its way.
  await expect(page.getByRole('heading', { name: 'Edit “Mine”' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Saving…' })).toBeFocused()
  refreshed()
  await expect(edit).toBeVisible()
})

test('Save finishes an edit that was saved although its answer was lost', async ({ page }) => {
  const { record, name, save, edit, error } = await openProfile(page)
  let saves = 0
  await page.route(api + '/characters/update', (route) => {
    saves += 1
    Object.assign(record, route.request().postDataJSON())
    return route.abort()
  })
  await name.fill('Mine')
  await save.click()
  await expect(error).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Edit “Mine”' })).toBeVisible()
  await save.click()
  await expect(edit).toBeVisible()
  expect(saves).toBe(1)
})

test('a session check during the read before a save loses neither profile', async ({ page }) => {
  const { record, name, save, question } = await openProfile(page, signedIn)
  await name.fill('Mine')
  record.name = 'Theirs'
  const read = await hold(page, '/characters')
  const reading = page.waitForRequest(api + '/characters')
  await save.click()
  await reading
  const finish = await recheck(page)
  const answered = page.waitForResponse(api + '/characters')
  read()
  await answered
  finish()
  await expect(question).toBeVisible()
  await expect(name).toHaveValue('Mine')
  expect(record.name).toBe('Theirs')
})

test('a profile brings its question into view on Enter, and its saved version clears an old error', async ({
  page,
}) => {
  const { record, name, keepMine, takeSaved, error } = await openProfile(page)
  await name.fill('Mine')
  record.name = 'Theirs'
  await refocus(page, '/characters')
  await expect(keepMine).toBeVisible()
  await expect(keepMine).not.toBeInViewport()
  await name.press('Enter')
  for (const answer of [keepMine, takeSaved]) await expect(answer).toBeInViewport({ ratio: 1 })
  await expect(name).toBeFocused()

  await fail(page, '/characters/update')
  await keepMine.click()
  await expect(error).toBeVisible()
  await takeSaved.click()
  await expect(name).toHaveValue('Theirs')
  await expect(error).toBeHidden()
})

// Opens what a sticker can do for its character. Changing `record` acts as another admin, and a
// save replaces the whole list of references, as in the API.
async function openIdentity(page: Page) {
  const server = await mockDashboard(page)
  const [record] = server['/characters']
  await page.route(api + '/characters/bindings', (route) =>
    route.fulfill({ json: [binding('mochi', 'cat', { manual: 'include' })] }),
  )
  let saves = 0
  await page.route(api + '/characters/update', (route) => {
    saves += 1
    return route.fulfill({ json: Object.assign(record, route.request().postDataJSON()) })
  })
  await page.goto('/#/library?sticker=cat')
  const inspector = page.getByRole('complementary')
  const button = (name: string) => inspector.getByRole('button', { name, exact: true })
  await button('More for Mochi').click()
  // The page is still loading. A test's own refresh must not join that read.
  await refocus(page, '/characters')
  return {
    server,
    record,
    saves: () => saves,
    add: button('Add as reference'),
    added: button('Reference'),
    full: inspector.getByText('Mochi already has 8 references.'),
    // A list that fails to load has an alert of its own, with a button to retry.
    error: inspector.getByRole('alert').filter({ hasNot: page.getByRole('button') }),
  }
}

test('adding a reference keeps one that was added elsewhere', async ({ page }) => {
  const { record, add, added } = await openIdentity(page)
  record.referenceStickerIds = ['dog']
  await add.click()
  await expect(added).toBeVisible()
  expect(record.referenceStickerIds).toEqual(['dog', 'cat'])
})

test('references that were filled up elsewhere take no more and say so', async ({ page }) => {
  const { record, saves, add, full } = await openIdentity(page)
  record.referenceStickerIds = ['1', '2', '3', '4', '5', '6', '7', '8']
  await add.click()
  await expect(full).toBeVisible()
  await expect(add).toHaveAttribute('aria-disabled', 'true')
  await expect(add).not.toHaveAttribute('aria-busy')
  expect(saves()).toBe(0)
})

test('a sticker that was made a reference elsewhere is not added again', async ({ page }) => {
  const { record, saves, add, added } = await openIdentity(page)
  record.referenceStickerIds = ['dog', 'cat']
  await add.click()
  await expect(added).toBeVisible()
  await expect(added).not.toHaveAttribute('aria-busy')
  expect(saves()).toBe(0)
})

test('a failed read before adding a reference saves nothing', async ({ page }) => {
  const { record, saves, add, added, error } = await openIdentity(page)
  record.referenceStickerIds = ['dog']
  const outage = await fail(page, '/characters')
  await add.click()
  await expect(error).toBeVisible()
  await expect(add).not.toHaveAttribute('aria-busy')
  expect(saves()).toBe(0)
  await outage.dispose()
  await add.click()
  await expect(added).toBeVisible()
  await expect(error).toBeHidden()
  expect(record.referenceStickerIds).toEqual(['dog', 'cat'])
})

test('a character deleted elsewhere takes no reference', async ({ page }) => {
  const { server, saves, add, error } = await openIdentity(page)
  server['/characters'] = []
  await add.click()
  await expect(error).toContainText('no longer exists')
  await expect(add).toBeHidden()
  expect(saves()).toBe(0)
})

test('the keyboard alone reaches the question and its answers', async ({ page }) => {
  const { record, text, save, saved, question, keepMine, takeSaved } = await openNote(page)
  await text.fill('Mine')
  record.context = 'Theirs'
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expect(save).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(question).toBeVisible()
  await expect(keepMine).toBeEnabled()
  // Save waits for the answer without losing focus.
  await expect(save).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Shift+Tab')
  await expect(takeSaved).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(keepMine).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(saved).toBeVisible()
  expect(record.context).toBe('Mine')
})

test.describe('on a phone in Traditional Chinese', () => {
  test.use({ locale: 'zh-TW', viewport: { width: 390, height: 844 } })

  test('the question names the note and holds its answers', async ({ page }) => {
    const server = await mockDashboard(page)
    await page.goto('/#/collections?collection=daily')
    await page.getByRole('button', { name: '分析背景' }).click()
    const editor = page.getByRole('dialog', { name: '分析背景' })
    await editor.getByRole('textbox').fill('我的說明')
    server['/collections'][0].context = '別人的說明'
    await refocus(page, '/collections')
    await expect(editor.getByText('角色與主題已在其他地方變更。')).toBeInViewport({ ratio: 1 })
    await expect(editor.getByRole('button', { name: '保留我的版本' })).toBeInViewport({ ratio: 1 })
    await editor.getByRole('button', { name: '改用已儲存的版本' }).click()
    await expect(editor.getByRole('textbox')).toHaveValue('別人的說明')
  })
})
