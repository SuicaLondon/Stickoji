import type { Locator, Page } from '@playwright/test'
import { character, collection, job } from '../src/testing/fixtures'
import { catalogCode } from '../src/utils/sticker/catalog-code'
import { fail, hold, mockDashboard, refocus } from './mock-api'
import { api, expect, test } from './test'

const question = (page: Page) => page.getByRole('dialog', { name: 'Discard your changes?' })

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

const nav = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name })

// Answers the question. Its button has focus already, so Enter presses it.
const stays = {
  button: (page: Page) => question(page).getByRole('button', { name: 'Keep editing' }).click(),
  Escape: (page: Page) => page.keyboard.press('Escape'),
  Enter: (page: Page) => page.keyboard.press('Enter'),
}
async function keepEditing(page: Page, how: keyof typeof stays = 'button') {
  await expect(question(page)).toBeVisible()
  await stays[how](page)
  await expect(question(page)).toBeHidden()
  // The browser reports a frame late that the question closed.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)))
}

const discard = (page: Page) =>
  question(page).getByRole('button', { name: 'Discard changes' }).click()

// Each form that can hold unsaved edits, a field to type into and how to save it.
type Form = {
  hash: string
  open?: (page: Page) => Promise<void>
  field: (page: Page) => Locator
  save: (page: Page) => Promise<void>
  path: string
}
const forms = {
  profile: {
    hash: '#/characters?character=mochi&edit=profile',
    field: (page) => page.getByRole('textbox', { name: 'Description' }),
    save: (page) => button(page, 'Save changes').click(),
    path: '/characters/update',
  },
  variant: {
    hash: '#/characters?character=mochi',
    open: (page) => button(page, 'Edit').click(),
    field: (page) => page.getByRole('textbox', { name: 'Visual features' }),
    save: (page) => button(page, 'Save').click(),
    path: '/characters/variants',
  },
  tags: {
    hash: '#/library?sticker=cat',
    field: (page) => page.getByRole('textbox', { name: 'Add a tag' }),
    save: async (page) => {
      await button(page, 'Add tag').click()
      await button(page, 'Save tags').click()
    },
    path: '/stickers/tags',
  },
  review: {
    hash: '#/library?sticker=cat&analysis=review',
    open: (page) => button(page, 'Correct Description').click(),
    field: (page) => page.getByRole('textbox', { name: 'Your correction to Description' }),
    save: (page) => button(page, 'Save as proposal').click(),
    path: '/stickers/reviews/edit',
  },
  note: {
    hash: '#/collections?collection=daily',
    open: (page) => button(page, 'Analysis context').click(),
    field: (page) => page.getByRole('dialog', { name: 'Analysis context' }).getByRole('textbox'),
    save: (page) => button(page, 'Save').click(),
    path: '/collections/context',
  },
} satisfies Record<string, Form>

async function openForm(page: Page, { hash, open, field }: Form) {
  await page.goto('/' + hash)
  await open?.(page)
  await expect(field(page)).toBeVisible()
}

// A dashboard that keeps what is saved, as the API does.
async function dashboard(page: Page) {
  const server = await mockDashboard(page)
  const variant = {
    id: 'v1',
    characterId: 'mochi',
    name: 'Raincoat',
    aliases: [],
    visualFeatures: 'A yellow coat',
    costume: true,
    avatarStickerId: null,
  }
  const mochi = character('mochi', { name: 'Mochi', variants: [variant] })
  server['/characters'] = [mochi]
  const saves: Record<string, (body: Record<string, unknown>) => unknown> = {
    '/characters': (body) => {
      const bao = character('bao', body)
      server['/characters'].push(bao)
      return bao
    },
    '/characters/update': (body) => Object.assign(mochi, body),
    '/characters/delete': () => server['/characters'].shift(),
    '/characters/variants': (body) => Object.assign(variant, body),
    '/characters/variants/delete': () => mochi.variants?.shift(),
    '/collections': (body) => {
      const rainy = collection('rainy', body)
      server['/collections'].push(rainy)
      server['/scope'].push({ collectionId: rainy.id, stickerIds: [] })
      return rainy
    },
    '/stickers/tags': ({ tags }) => Object.assign(server['/stickers'][0], { manual_tags: tags }),
    '/collections/context': ({ context }) => Object.assign(server['/collections'][0], { context }),
    '/stickers/reviews/edit': () => job('j1', { sticker_id: 'cat', state: 'review' }),
  }
  for (const [path, save] of Object.entries(saves))
    await page.route(api + path, (route) => {
      if (route.request().method() !== 'POST') return route.fallback()
      return route.fulfill({ json: save(route.request().postDataJSON()) })
    })
  return server
}

const heading = (name: string) => (page: Page) =>
  page.getByRole('main').getByRole('heading', { name, level: 1, exact: true })

const inspector = (page: Page) => page.getByRole('complementary')

// A way to leave, the address it leads to and what is on screen there.
type Way = {
  go: (page: Page) => Promise<unknown>
  to: string
  shows: (page: Page) => Locator
}
const sidebar: Way = {
  go: (page) => nav(page, 'Collections').click(),
  to: '#/collections',
  shows: heading('Collections'),
}
// Every form below opens from the queue.
const back: Way = {
  go: (page) => page.goBack(),
  to: '#/queue',
  shows: heading('Analysis queue'),
}
const link = (name: string, to: string, title: string): Way => ({
  go: (page) => page.getByRole('main').getByRole('link', { name, exact: true }).click(),
  to,
  shows: heading(title),
})
const anotherSticker: Way = {
  go: (page) => page.locator('[data-sticker="dog"]').click(),
  to: '#/library?sticker=dog',
  shows: (page) => page.getByRole('complementary', { name: catalogCode('dogdigest') }),
}
const closeButton: Way = {
  go: (page) => inspector(page).getByRole('button', { name: 'Close' }).click(),
  to: '#/library',
  shows: (page) => page.getByRole('main').filter({ hasNot: inspector(page) }),
}

const ways: [Form, string, Way][] = [
  [forms.profile, 'a sidebar link from an edited profile', sidebar],
  [
    forms.profile,
    'a link on the page of an edited profile',
    link('Mochi', forms.variant.hash, 'Mochi'),
  ],
  [forms.profile, 'Back from an edited profile', back],
  [forms.variant, 'a sidebar link from an edited variant', sidebar],
  [
    forms.variant,
    'a link on the page of an edited variant',
    link('All characters', '#/characters', 'Characters'),
  ],
  [forms.variant, 'Back from an edited variant', back],
  [forms.tags, 'opening another sticker over a typed tag', anotherSticker],
  [forms.tags, 'closing the inspector over a typed tag', closeButton],
  [forms.tags, 'leaving the library over a typed tag', sidebar],
  [forms.tags, 'Back from a typed tag', back],
  [forms.review, 'Back from an edited review', back],
  [forms.note, 'Back from an edited note', back],
]

for (const [form, name, { go, to, shows }] of ways)
  test(`${name} asks, but not without edits`, async ({ page }) => {
    await dashboard(page)
    await page.goto('/#/queue')
    await openForm(page, form)
    await go(page)
    await expect(page).toHaveURL('/' + to)
    await expect(shows(page)).toBeVisible()
    await expect(question(page)).toBeHidden()

    await page.goto('/#/queue')
    await openForm(page, form)
    const field = form.field(page)
    await field.fill('Mine')
    for (const how of ['button', 'Escape'] as const) {
      await go(page)
      await keepEditing(page, how)
      await expect(page).toHaveURL('/' + form.hash)
      await expect(field).toHaveValue('Mine')
    }
    await go(page)
    await discard(page)
    await expect(page).toHaveURL('/' + to)
    await expect(shows(page)).toBeVisible()
    await expect(question(page)).toBeHidden()
  })

for (const [size, viewport] of Object.entries({
  drawer: { width: 1024, height: 768 },
  phone: { width: 390, height: 844 },
})) {
  const closing: Record<string, (page: Page) => Promise<unknown>> = {
    Escape: (page) => page.keyboard.press('Escape'),
    'its close button': closeButton.go,
    Back: (page) => page.goBack(),
  }
  // The dimmed page beside the drawer. On a phone the inspector covers it.
  if (size === 'drawer') closing['a click beside it'] = (page) => page.mouse.click(100, 400)
  for (const [name, close] of Object.entries(closing))
    test(`closing the inspector with ${name} asks at ${size} width`, async ({ page }) => {
      await page.setViewportSize(viewport)
      await dashboard(page)
      await page.goto('/#/library')
      const tile = page.locator('[data-sticker="cat"]')
      await tile.click()
      await expect(inspector(page)).toBeVisible()
      await close(page)
      await expect(inspector(page)).toBeHidden()
      await expect(page).toHaveURL('/#/library')

      await tile.click()
      const tag = forms.tags.field(page)
      await tag.fill('Mine')
      for (const how of ['button', 'Escape'] as const) {
        await close(page)
        await expect(question(page)).toBeInViewport({ ratio: 1 })
        await keepEditing(page, how)
        await expect(page).toHaveURL('/' + forms.tags.hash)
        await expect(tag).toHaveValue('Mine')
      }
      // Typing goes on where it was.
      if (name !== 'its close button') {
        await page.keyboard.type(' too')
        await expect(tag).toHaveValue('Mine too')
      }
      await close(page)
      await discard(page)
      await expect(inspector(page)).toBeHidden()
      await expect(question(page)).toBeHidden()
      await expect(tile).toBeFocused()
    })
}

// The addresses in the tab's history, and which of them is open.
async function trail(page: Page) {
  const client = await page.context().newCDPSession(page)
  const { currentIndex, entries } = await client.send('Page.getNavigationHistory')
  await client.detach()
  const hashes = entries.map(({ url }) => new URL(url).hash)
  return { at: hashes[currentIndex], entries: hashes.filter((hash) => hash !== '') }
}

test('Back and Forward ask while the page and its title stay, and keep the whole history', async ({
  page,
}) => {
  await dashboard(page)
  const { hash, field } = forms.profile
  const entries = ['#/queue', '#/collections', hash, '#/search']
  for (const entry of entries) await page.goto('/' + entry)
  await page.goBack()
  await field(page).fill('Mine')

  for (const go of [() => page.goBack(), () => page.goForward()]) {
    await go()
    await expect(question(page)).toBeVisible()
    await expect(field(page)).toHaveValue('Mine')
    await expect(page).toHaveTitle('Mochi · Stickoji')
    await keepEditing(page)
    await expect(page).toHaveURL('/' + hash)
    expect(await trail(page)).toEqual({ at: hash, entries })
  }

  await page.goBack()
  await discard(page)
  await expect(sidebar.shows(page)).toBeVisible()
  expect(await trail(page)).toEqual({ at: '#/collections', entries })
  await page.goBack()
  await expect(back.shows(page)).toBeVisible()
  await page.goForward()
  await page.goForward()
  await expect(field(page)).toHaveValue('')
  await expect(question(page)).toBeHidden()
})

test('a review opens over unsaved tags without asking, and Back closes only the review', async ({
  page,
}) => {
  await dashboard(page)
  await openForm(page, forms.tags)
  const tag = forms.tags.field(page)
  await tag.fill('Mine')
  await inspector(page).getByRole('link', { name: 'Correct analysis' }).click()
  const sheet = page.getByRole('dialog', { name: 'Correct analysis' })
  await expect(sheet).toBeVisible()
  await expect(question(page)).toBeHidden()
  await page.goBack()
  await expect(sheet).toBeHidden()
  await expect(question(page)).toBeHidden()
  await expect(tag).toHaveValue('Mine')
  await nav(page, 'Collections').click()
  await expect(question(page)).toBeVisible()
})

for (const form of [forms.review, forms.note])
  test(`Back while the dialog at ${form.hash} asks leaves one question`, async ({ page }) => {
    await dashboard(page)
    await page.goto('/#/queue')
    await openForm(page, form)
    const field = form.field(page)
    await field.fill('Mine')
    await page.keyboard.press('Escape')
    await expect(question(page)).toBeVisible()
    await page.goBack()
    // The dialog's question gives way to the page's, which answers Escape alone.
    await expect(page.locator('dialog[open]')).toHaveCount(2)
    await keepEditing(page, 'Escape')
    await expect(page).toHaveURL('/' + form.hash)
    await expect(field).toBeFocused()
    await expect(field).toHaveValue('Mine')

    await page.keyboard.press('Escape')
    await expect(question(page)).toBeVisible()
    await page.goBack()
    await discard(page)
    await expect(back.shows(page)).toBeVisible()
    await expect(page.locator('dialog[open]')).toHaveCount(0)
  })

test('discarding a review in its own dialog asks once and keeps the tags below', async ({
  page,
}) => {
  await dashboard(page)
  await openForm(page, forms.tags)
  await forms.tags.field(page).fill('Mine')
  await openForm(page, forms.review)
  await forms.review.field(page).fill('Mine')
  await page.keyboard.press('Escape')
  await discard(page)
  await expect(page).toHaveURL('/' + forms.tags.hash)
  await expect(question(page)).toBeHidden()
  await expect(forms.tags.field(page)).toHaveValue('Mine')
})

for (const [name, form] of Object.entries<Form>(forms))
  test(`closing or reloading the tab warns only with unsaved edits: ${name}`, async ({ page }) => {
    await dashboard(page)
    const warnings: string[] = []
    page.on('dialog', (dialog) => {
      warnings.push(dialog.type())
      return dialog.dismiss()
    })
    await openForm(page, form)
    const field = form.field(page)
    const saved = await field.inputValue()
    await page.reload()
    await openForm(page, form)
    await field.fill('Mine')
    await page.evaluate(() => window.location.reload())
    await expect.poll(() => warnings).toEqual(['beforeunload'])
    await page.close({ runBeforeUnload: true })
    await expect.poll(() => warnings).toEqual(['beforeunload', 'beforeunload'])
    await expect(field).toHaveValue('Mine')
    await expect(question(page)).toBeHidden()
    await field.fill(saved)
    await page.reload()
    expect(warnings).toHaveLength(2)
  })

test('saving or discarding an edited profile leaves without asking', async ({ page }) => {
  await dashboard(page)
  const { field } = forms.profile
  // The API leaves out spaces around the text, so the second save changes nothing.
  for (const text of ['Likes naps', 'Likes naps ']) {
    await openForm(page, forms.profile)
    await field(page).fill(text)
    await button(page, 'Save changes').click()
    await expect(page).toHaveURL('/' + forms.variant.hash)
    await expect(page.getByText('Likes naps')).toBeVisible()
    await expect(question(page)).toBeHidden()
  }

  await openForm(page, forms.profile)
  await field(page).fill('Mine')
  await button(page, 'Discard changes').click()
  await expect(page).toHaveURL('/' + forms.variant.hash)
  await expect(page.getByText('Likes naps')).toBeVisible()
  await expect(question(page)).toBeHidden()
})

// Where a new character starts, and what opens once it is saved.
const fromSticker = '#/characters?character=new&sticker=dog'
const starts = [
  ['its own page', '#/characters?character=new', '#/characters?character=bao'],
  ['its sticker', fromSticker, anotherSticker.to],
  [
    'its collection',
    '#/characters?character=new&collection=daily',
    '#/collections?collection=daily',
  ],
] as const

for (const [name, from, to] of starts)
  test(`saving a new character opens ${name} without asking`, async ({ page }) => {
    await dashboard(page)
    await page.goto('/' + from)
    const field = page.getByRole('textbox', { name: 'Name' })
    await field.fill('Bao')
    await nav(page, 'Collections').click()
    await keepEditing(page)
    await expect(field).toHaveValue('Bao')
    await button(page, 'Save character').click()
    await expect(page).toHaveURL('/' + to)
    await expect(field).toBeHidden()
    await expect(question(page)).toBeHidden()
  })

test('discarding a new character opens an empty form for another sticker, which asks again', async ({
  page,
}) => {
  await dashboard(page)
  for (const sticker of ['cat', 'dog'])
    await page.goto('/#/characters?character=new&sticker=' + sticker)
  const field = page.getByRole('textbox', { name: 'Name' })
  await field.fill('Bao')
  await page.goBack()
  await discard(page)
  await expect(page).toHaveURL('/#/characters?character=new&sticker=cat')
  await expect(field).toHaveValue('')
  await field.fill('Bao')
  await sidebar.go(page)
  await keepEditing(page)
  await expect(field).toHaveValue('Bao')
})

test('leaving out the link to its sticker is an edit of a new character until it is back', async ({
  page,
}) => {
  await dashboard(page)
  await page.goto('/' + fromSticker)
  const link = page.getByRole('checkbox', { name: 'Link sticker dogdig to this character' })
  await link.uncheck()
  await sidebar.go(page)
  await keepEditing(page)
  await expect(link).not.toBeChecked()
  await expect(button(page, 'Discard changes')).toBeVisible()

  await link.check()
  await expect(button(page, 'Cancel')).toBeVisible()
  await sidebar.go(page)
  await expect(sidebar.shows(page)).toBeVisible()
  await expect(question(page)).toBeHidden()
})

test('a new character saved without the link to its sticker leaves without asking', async ({
  page,
}) => {
  await dashboard(page)
  const links: unknown[] = []
  page.on('request', (request) => {
    if (request.url() === api + '/characters/stickers') links.push(request.postDataJSON())
  })
  await page.goto('/' + fromSticker)
  await page.getByRole('textbox', { name: 'Name' }).fill('Bao')
  await page.getByRole('checkbox', { name: 'Link sticker dogdig to this character' }).uncheck()
  await button(page, 'Save character').click()
  await expect(anotherSticker.shows(page)).toBeVisible()
  await expect(question(page)).toBeHidden()
  expect(links).toEqual([])
})

test('a character saved without the link to its sticker has nothing left to ask about', async ({
  page,
}) => {
  await dashboard(page)
  await fail(page, '/characters/stickers')
  await page.goto('/#/characters?character=new&sticker=dog')
  await page.getByRole('textbox', { name: 'Name' }).fill('Bao')
  await button(page, 'Save character').click()
  await expect(page.getByRole('main').getByRole('alert')).toBeVisible()
  await sidebar.go(page)
  await expect(sidebar.shows(page)).toBeVisible()
  await expect(question(page)).toBeHidden()
})

test('a variant that was saved, cancelled or deleted has nothing left to ask about', async ({
  page,
}) => {
  await dashboard(page)
  await openForm(page, forms.variant)
  const field = forms.variant.field(page)
  for (const close of ['Save', 'Cancel', 'Delete variant']) {
    await field.fill('Mine, then ' + close)
    await button(page, close).click()
    if (close === 'Delete variant')
      await page.getByRole('dialog').getByRole('button', { name: close }).click()
    await expect(field).toBeHidden()
    await sidebar.go(page)
    await expect(sidebar.shows(page)).toBeVisible()
    await page.goBack()
    if (close !== 'Delete variant') await forms.variant.open(page)
  }
  await expect(question(page)).toBeHidden()
})

for (const refresh of ['works', 'fails'])
  test(`deleting an edited character leaves without asking when the refresh ${refresh}`, async ({
    page,
  }) => {
    await dashboard(page)
    await openForm(page, forms.profile)
    await forms.profile.field(page).fill('Mine')
    if (refresh === 'fails') await fail(page, '/characters')
    await button(page, 'Delete character…').click()
    await page.getByRole('dialog').getByRole('button', { name: 'Delete character' }).click()
    await expect(page).toHaveURL('/#/characters')
    await expect(heading('Characters')(page)).toBeVisible()
    await expect(question(page)).toBeHidden()
  })

test('a character deleted elsewhere gives up its address and its edits without asking', async ({
  page,
}) => {
  const server = await dashboard(page)
  await page.goto('/#/queue')
  await openForm(page, forms.profile)
  await forms.profile.field(page).fill('Mine')
  server['/characters'].shift()
  await refocus(page, '/characters')
  await expect(heading('Characters')(page)).toBeVisible()
  await expect(page).toHaveURL('/#/characters')
  await expect(question(page)).toBeHidden()
  await page.goBack()
  await expect(back.shows(page)).toBeVisible()
})

test('a character made elsewhere while the browser is offline keeps its address until it loads', async ({
  page,
}) => {
  const server = await dashboard(page)
  await page.goto('/#/characters')
  await expect(page.getByRole('main').getByRole('link', { name: 'Mochi' })).toBeVisible()
  await page.context().setOffline(true)
  server['/characters'].push(character('bao', { name: 'Bao' }))
  await page.goto('/#/characters?character=bao')
  await expect(heading('Characters')(page)).toBeVisible()
  await page.context().setOffline(false)
  await expect(heading('Bao')(page)).toBeVisible()
  await expect(page).toHaveURL('/#/characters?character=bao')
})

for (const from of ['#/characters', '#/characters?character=new', forms.profile.hash])
  test(`a character made elsewhere opens from ${from}`, async ({ page }) => {
    const server = await dashboard(page)
    const read = page.waitForResponse(api + '/characters')
    await page.goto('/' + from)
    await (await read).finished()
    await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible()
    server['/characters'].push(character('bao', { name: 'Bao' }))
    await page.goto('/#/characters?character=bao')
    await expect(heading('Bao')(page)).toBeVisible()
    await expect(page).toHaveURL('/#/characters?character=bao')
  })

// What was edited is gone, so the answer no longer matters and the admin goes on.
for (const [name, form, list, path] of [
  ['sticker', forms.tags, '/stickers', '/stickers/sync'],
  ['character', forms.profile, '/characters', '/characters'],
] as const)
  for (const [way, { go, to, shows }] of Object.entries({ 'a link': sidebar, Back: back }))
    test(`a ${name} deleted elsewhere while ${way} asks lets it go on`, async ({ page }) => {
      const server = await dashboard(page)
      await page.goto('/#/queue')
      await openForm(page, form)
      await form.field(page).fill('Mine')
      await go(page)
      await expect(question(page)).toBeVisible()
      server[list].shift()
      await refocus(page, path)
      await expect(shows(page)).toBeVisible()
      await expect(question(page)).toBeHidden()
      const entries = ['#/queue', form.hash]
      if (way === 'a link') entries.push(to)
      expect(await trail(page)).toEqual({ at: to, entries })
    })

for (const [way, { go }] of Object.entries({ 'a link': sidebar, Back: back }))
  test(`an address that loses nothing opens at once, even while ${way} asks`, async ({ page }) => {
    await dashboard(page)
    await page.goto('/#/queue')
    await openForm(page, forms.tags)
    await forms.tags.field(page).fill('Mine')
    await go(page)
    await expect(question(page)).toBeVisible()
    await page.goto('/' + forms.review.hash)
    await expect(question(page)).toBeHidden()
    await page.keyboard.press('Escape')
    await expect(page).toHaveURL('/' + forms.tags.hash)
    await expect(forms.tags.field(page)).toHaveValue('Mine')
  })

test('a link chosen while the browser still returns to the page asks again', async ({ page }) => {
  // Returning takes a while.
  await page.addInitScript(() => {
    const { navigation } = window as unknown as {
      navigation: { traverseTo: (key: string) => unknown }
    }
    const traverseTo = navigation.traverseTo.bind(navigation)
    navigation.traverseTo = (key) => {
      setTimeout(() => traverseTo(key), 400)
      return { committed: Promise.resolve() }
    }
  })
  await dashboard(page)
  await page.goto('/#/queue')
  await openForm(page, forms.profile)
  await forms.profile.field(page).fill('Mine')
  await page.goBack()
  await keepEditing(page)
  await sidebar.go(page)
  await expect(question(page)).toBeVisible()
  await expect(page).toHaveURL('/' + forms.profile.hash)
  await expect(question(page)).toBeVisible()
  await discard(page)
  await expect(sidebar.shows(page)).toBeVisible()
  expect(await trail(page)).toEqual({
    at: '#/collections',
    entries: ['#/queue', forms.profile.hash, '#/collections'],
  })
})

test('several quick steps back ask once, and leaving takes them all', async ({ page }) => {
  await dashboard(page)
  const { hash, field } = forms.profile
  const entries = ['#/queue', '#/import', '#/collections', hash]
  for (const entry of entries) await page.goto('/' + entry)
  await field(page).fill('Mine')
  const client = await page.context().newCDPSession(page)
  const { currentIndex, entries: all } = await client.send('Page.getNavigationHistory')
  for (const wait of [0, 40, 120]) {
    for (const steps of [1, 2, 3]) {
      await client.send('Page.navigateToHistoryEntry', { entryId: all[currentIndex - steps]!.id })
      await page.waitForTimeout(wait)
    }
    await expect(page).toHaveURL('/#/queue')
    await keepEditing(page)
    await expect(page).toHaveURL('/' + hash)
    expect(await trail(page)).toEqual({ at: hash, entries })
    await expect(field(page)).toHaveValue('Mine')
  }
  await page.evaluate(() => window.history.go(-3))
  await discard(page)
  await expect(back.shows(page)).toBeVisible()
  expect(await trail(page)).toEqual({ at: '#/queue', entries })
})

test('a browser without the Navigation API still asks and keeps the address right', async ({
  page,
}) => {
  await page.addInitScript(() => Object.defineProperty(window, 'navigation', { value: undefined }))
  await dashboard(page)
  await page.goto('/#/queue')
  await openForm(page, forms.profile)
  await forms.profile.field(page).fill('Mine')
  for (const { go } of [back, sidebar]) {
    await go(page)
    await keepEditing(page)
    await expect(page).toHaveURL('/' + forms.profile.hash)
    await expect(forms.profile.field(page)).toHaveValue('Mine')
  }
  await sidebar.go(page)
  await discard(page)
  await expect(sidebar.shows(page)).toBeVisible()
  await expect(page).toHaveURL('/' + sidebar.to)

  // The Escape that closes the drawer does not also answer the question it raises.
  await page.setViewportSize({ width: 1024, height: 768 })
  await openForm(page, forms.tags)
  await forms.tags.field(page).fill('Mine')
  await page.keyboard.press('Escape')
  await keepEditing(page)
  await expect(page).toHaveURL('/' + forms.tags.hash)
  await expect(forms.tags.field(page)).toHaveValue('Mine')
})

// Counts every question from here on, even one that goes away at once.
async function countQuestions(page: Page) {
  let count = 0
  await page.exposeFunction('asked', () => count++)
  await page.evaluate(() => {
    const show = HTMLDialogElement.prototype.showModal
    HTMLDialogElement.prototype.showModal = function () {
      const { asked } = window as unknown as { asked: () => void }
      if (this.textContent.includes('Discard your changes?')) asked()
      return show.call(this)
    }
  })
  return () => count
}

for (const [name, form] of Object.entries<Form>(forms))
  test(`leaving during a save that lands asks nothing: ${name}`, async ({ page }) => {
    await dashboard(page)
    await page.goto('/#/queue')
    await openForm(page, form)
    const asked = await countQuestions(page)
    await form.field(page).fill('Mine')
    const accept = await hold(page, form.path)
    const sent = page.waitForRequest(api + form.path)
    await form.save(page)
    await sent
    await page.goBack()
    await expect(form.field(page)).toBeVisible()
    accept()
    await expect(back.shows(page)).toBeVisible()
    await expect(page).toHaveURL('/#/queue')
    expect(asked()).toBe(0)
  })

const refreshes = {
  profile: '/characters',
  variant: '/characters',
  tags: '/stickers/sync',
  review: '/stickers/reviews',
  note: '/collections',
}
// Lets a save end after the admin has left, which must not take them back.
async function staysAt(page: Page, { to, shows }: Way, path: string, end: () => void) {
  const ended = page.waitForResponse(api + path)
  end()
  await (await ended).finished()
  await page.waitForTimeout(100)
  await expect(page).toHaveURL('/' + to)
  await expect(shows(page)).toBeVisible()
}

for (const [name, form] of Object.entries<Form>(forms))
  test(`edits the API has accepted are saved before the refresh ends: ${name}`, async ({
    page,
  }) => {
    await dashboard(page)
    await page.goto('/#/queue')
    await openForm(page, form)
    const asked = await countQuestions(page)
    await form.field(page).fill('Mine')
    const accept = await hold(page, form.path)
    const sent = page.waitForRequest(api + form.path)
    await form.save(page)
    await sent
    const refresh = refreshes[name as keyof typeof refreshes]
    const end = await hold(page, refresh)
    const refreshing = page.waitForRequest(api + refresh)
    accept()
    await refreshing
    await expect(form.field(page)).toBeVisible()
    await page.goBack()
    await expect(back.shows(page)).toBeVisible()
    expect(asked()).toBe(0)
    await staysAt(page, back, refresh, end)
  })

test('a new character the API has accepted is saved before the refresh ends', async ({ page }) => {
  await dashboard(page)
  await page.goto('/#/characters?character=new')
  const asked = await countQuestions(page)
  const name = page.getByRole('textbox', { name: 'Name' })
  await name.fill('Bao')
  const accept = await hold(page, '/characters')
  const sent = page.waitForRequest(
    (request) => request.url() === api + '/characters' && request.method() === 'POST',
  )
  await button(page, 'Save character').click()
  await sent
  const end = await hold(page, '/characters')
  const refreshing = page.waitForRequest(api + '/characters')
  accept()
  await refreshing
  await expect(name).toBeVisible()
  await sidebar.go(page)
  await expect(sidebar.shows(page)).toBeVisible()
  expect(asked()).toBe(0)
  await staysAt(page, sidebar, '/characters', end)
})

for (const [form, action] of [
  [forms.profile, 'Delete character'],
  [forms.variant, 'Delete variant'],
] as const)
  test(`${action} drops the edits before the refresh ends`, async ({ page }) => {
    await dashboard(page)
    await page.goto('/#/queue')
    await openForm(page, form)
    const asked = await countQuestions(page)
    await form.field(page).fill('Mine')
    await page.getByRole('button', { name: action }).click()
    await hold(page, '/characters')
    const refreshing = page.waitForRequest(api + '/characters')
    await page.getByRole('dialog').getByRole('button', { name: action }).click()
    await refreshing
    await page.goBack()
    await expect(back.shows(page)).toBeVisible()
    expect(asked()).toBe(0)
  })

test('a variant deleted late closes only its own form', async ({ page }) => {
  await dashboard(page)
  await openForm(page, forms.variant)
  await button(page, 'Delete variant').click()
  const accept = await hold(page, '/characters/variants/delete')
  const confirm = page.getByRole('dialog')
  await confirm.getByRole('button', { name: 'Delete variant' }).click()
  await confirm.getByRole('button', { name: 'Cancel' }).click()
  await button(page, 'Cancel').click()
  await button(page, 'New variant').click()
  const features = forms.variant.field(page)
  await features.fill('A blue hat')

  accept()
  await expect(page.getByRole('heading', { name: 'Raincoat' })).toBeHidden()
  await expect(features).toHaveValue('A blue hat')
})

test('leaving while a character from a sticker is saved still links them', async ({ page }) => {
  await dashboard(page)
  await page.goto('/#/characters?character=new&sticker=dog')
  await page.getByRole('textbox', { name: 'Name' }).fill('Bao')
  const read = await hold(page, '/characters')
  const end = await hold(page, '/characters/stickers')
  const linked = page.waitForRequest(api + '/characters/stickers')
  await button(page, 'Save character').click()
  await expect(button(page, 'Saving…')).toBeVisible()
  await expect(page.getByRole('checkbox')).toHaveCSS('opacity', '0.6')
  await page.getByRole('checkbox').press('Space')
  await button(page, 'Draft with AI…').press('Enter')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await sidebar.go(page)
  read()
  await expect(sidebar.shows(page)).toBeVisible()
  expect((await linked).postDataJSON()).toMatchObject({ characterId: 'bao', stickerIds: ['dog'] })
  await staysAt(page, sidebar, '/characters/stickers', end)
})

test('a character created after its form was discarded is still linked to its sticker', async ({
  page,
}) => {
  await dashboard(page)
  await page.goto('/#/characters?character=new&sticker=dog')
  await page.getByRole('textbox', { name: 'Name' }).fill('Bao')
  const accept = await hold(page, '/characters')
  const sent = page.waitForRequest(
    (request) => request.url() === api + '/characters' && request.method() === 'POST',
  )
  await button(page, 'Save character').click()
  await sent
  await sidebar.go(page)
  await discard(page)
  await expect(sidebar.shows(page)).toBeVisible()
  const linked = page.waitForRequest(api + '/characters/stickers')
  accept()
  expect((await linked).postDataJSON()).toMatchObject({ characterId: 'bao', stickerIds: ['dog'] })
})

test('a profile edit discarded while its save still reads is never written', async ({ page }) => {
  await dashboard(page)
  const { profile } = forms
  const written: unknown[] = []
  page.on('request', (request) => {
    if (request.url() === api + profile.path) written.push(request.postDataJSON())
  })
  await page.goto('/#/queue')
  await openForm(page, profile)
  await profile.field(page).fill('Dropped')
  const release = await hold(page, '/characters')
  const reading = page.waitForRequest(api + '/characters')
  await profile.save(page)
  const read = await reading
  await page.goBack()
  await discard(page)
  await expect(back.shows(page)).toBeVisible()

  await openForm(page, profile)
  await profile.field(page).fill('Mine')
  await profile.save(page)
  release()
  await (await read.response())!.finished()
  await expect(page).toHaveURL('/' + forms.variant.hash)
  expect(written).toEqual([{ id: 'mochi', description: 'Mine' }])
})

for (const [way, { go, to, shows }] of Object.entries({ 'a link': sidebar, Back: back }))
  test(`${way} during a save that fails asks, and staying shows why`, async ({ page }) => {
    await dashboard(page)
    await page.goto('/#/queue')
    const { profile } = forms
    await openForm(page, profile)
    await profile.field(page).fill('Mine')
    await fail(page, profile.path)
    const answer = await hold(page, profile.path)
    await profile.save(page)
    await go(page)
    answer()
    await keepEditing(page)
    await expect(page).toHaveURL('/' + profile.hash)
    await expect(profile.field(page)).toHaveValue('Mine')
    await expect(page.getByRole('main').getByRole('alert')).toBeVisible()
    await go(page)
    await discard(page)
    await expect(shows(page)).toBeVisible()
    await expect(page).toHaveURL('/' + to)
  })

test('a slow save asks after a moment, and goes on by itself once it lands', async ({ page }) => {
  await dashboard(page)
  await openForm(page, forms.tags)
  await forms.tags.field(page).fill('Mine')
  const accept = await hold(page, forms.tags.path)
  await forms.tags.save(page)
  await anotherSticker.go(page)
  await expect(question(page)).toBeVisible()
  accept()
  await expect(question(page)).toBeHidden()
  await expect(anotherSticker.shows(page)).toBeVisible()
  await page.goBack()
  await expect(inspector(page).getByRole('button', { name: 'Remove tag Mine' })).toBeVisible()
})

// These saves read the record again first and stop when it changed.
for (const [name, form, list, change] of [
  ['note', forms.note, '/collections', { context: 'Theirs' }],
  ['variant', forms.variant, '/characters', { visualFeatures: 'Theirs' }],
  ['profile', forms.profile, '/characters', { description: 'Theirs' }],
] as const)
  test(`leaving during a save that finds the ${name} changed elsewhere asks`, async ({ page }) => {
    const server = await dashboard(page)
    await page.goto('/#/queue')
    await openForm(page, form)
    await form.field(page).fill('Mine')
    let [record]: object[] = server[list]
    if (name === 'variant') record = server['/characters'][0].variants![0]!
    Object.assign(record!, change)
    const read = await hold(page, list)
    await form.save(page)
    await page.goBack()
    read()
    await keepEditing(page)
    await expect(page).toHaveURL('/' + form.hash)
    await expect(form.field(page)).toHaveValue('Mine')
    await expect(button(page, 'Keep my version')).toBeVisible()
    await button(page, 'Keep my version').click()
    await expect(button(page, 'Keep my version')).toBeHidden()
    expect(Object.values(record!)).toContain('Mine')
  })

test('a tag added but not saved is an edit until it is removed', async ({ page }) => {
  await dashboard(page)
  await openForm(page, forms.tags)
  await forms.tags.field(page).fill('Mine')
  await button(page, 'Add tag').click()
  await sidebar.go(page)
  await keepEditing(page)
  await button(page, 'Remove tag Mine').click()
  await sidebar.go(page)
  await expect(sidebar.shows(page)).toBeVisible()
  await expect(question(page)).toBeHidden()
})

test('another entry with the same address keeps the edits, so Back to it does not ask', async ({
  page,
}) => {
  await dashboard(page)
  const { profile } = forms
  await page.goto('/#/queue')
  await openForm(page, profile)
  await page.evaluate(() => window.history.pushState('second', ''))
  await profile.field(page).fill('Mine')
  await page.goBack()
  await expect(profile.field(page)).toHaveValue('Mine')
  await expect(question(page)).toBeHidden()

  // Staying returns to the entry the page was on, not to the other one.
  await page.goForward()
  const backToQueue = () => page.evaluate(() => window.history.go(-2))
  await backToQueue()
  await keepEditing(page)
  await expect.poll(() => page.evaluate(() => window.history.state)).toBe('second')
  await backToQueue()
  await discard(page)
  await expect(back.shows(page)).toBeVisible()
})

test('a running import does not delay the question', async ({ page }) => {
  await dashboard(page)
  await hold(page, '/imports/telegram/preview')
  await page.goto('/#/import')
  await page.getByRole('main').getByRole('textbox').fill('https://t.me/addstickers/sleepy')
  const sent = page.waitForRequest(api + '/imports/telegram/preview')
  await page.keyboard.press('Enter')
  await sent
  await openForm(page, forms.profile)
  await forms.profile.field(page).fill('Mine')
  await sidebar.go(page)
  await expect(question(page)).toBeVisible({ timeout: 500 })
})

test('a profile takes no edits while it is being saved, and loses neither edits nor focus if that fails', async ({
  page,
}) => {
  const server = await dashboard(page)
  Object.assign(server['/characters'][0], { aliases: ['Momo'], referenceStickerIds: ['cat'] })
  const { profile } = forms
  await openForm(page, profile)
  const name = page.getByRole('textbox', { name: 'Name' })
  const alias = page.getByRole('textbox', { name: 'Add an alias' })
  const chip = button(page, 'Daily replies')
  await profile.field(page).fill('Mine')
  await fail(page, profile.path)
  const answer = await hold(page, profile.path)
  await name.press('Enter')
  await expect(button(page, 'Saving…')).toBeVisible()
  await page.keyboard.type(', later')
  await expect(name).toBeFocused()
  for (const label of ['Name', 'Add an alias', 'Species', 'Description', 'Visual features'])
    await expect(page.getByRole('textbox', { name: label })).toHaveAttribute('readonly')
  await profile.field(page).pressSequentially(', later')
  await alias.pressSequentially('chi')
  await alias.press('Enter')
  const choose = button(page, 'Choose stickers')
  const add = button(page, 'Add')
  const removeAlias = button(page, 'Remove alias Momo')
  const removeSticker = button(page, 'Remove ' + catalogCode('catdigest'))
  // The title of the fieldset stands for every control without one of its own.
  for (const titled of [page.locator('fieldset'), add, removeSticker])
    await expect(titled).toHaveAttribute('title', 'Saving…')
  for (const waiting of [chip, choose, add, removeAlias, removeSticker]) {
    await expect(waiting).toBeDisabled()
    await expect(waiting).toHaveCSS('opacity', '0.6')
    await waiting.press('Enter')
  }
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await name.focus()
  answer()
  await expect(page.getByRole('main').getByRole('alert')).toBeVisible()
  await expect(name).toBeFocused()
  await expect(name).toHaveValue('Mochi')
  await expect(profile.field(page)).toHaveValue('Mine')
  await expect(alias).toHaveValue('')
  await expect(chip).toHaveAttribute('aria-pressed', 'false')
  await expect(removeAlias).toBeVisible()
  await expect(removeSticker).toBeVisible()
})

test('an alias typed but not added is an edit, and leaving says that it is discarded', async ({
  page,
}) => {
  await dashboard(page)
  await openForm(page, forms.profile)
  const alias = page.getByRole('textbox', { name: 'Add an alias' })
  await alias.fill('Mo')
  // Save says why it waits, so the keyboard reaches it.
  await button(page, 'Save changes').focus()
  await expect(button(page, 'Save changes')).toBeFocused()
  await sidebar.go(page)
  await keepEditing(page)
  await expect(alias).toHaveValue('Mo')
  await button(page, 'Discard changes').click()
  await expect(page).toHaveURL('/' + forms.variant.hash)
  await expect(question(page)).toBeHidden()
})

for (const [name, { hash, save, path }] of Object.entries({
  'an existing': { hash: forms.profile.hash, save: 'Save changes', path: forms.profile.path },
  'a new': { hash: '#/characters?character=new', save: 'Save character', path: '/characters' },
}))
  test(`saving ${name} character waits for an alias typed but not added`, async ({ page }) => {
    await dashboard(page)
    await page.goto('/' + hash)
    const sent: Record<string, unknown>[] = []
    page.on('request', (request) => {
      if (request.url() === api + path && request.method() === 'POST')
        sent.push(request.postDataJSON())
    })
    const field = page.getByRole('textbox', { name: 'Name' })
    const alias = page.getByRole('textbox', { name: 'Add an alias' })
    const reason = page
      .getByRole('main')
      .getByText('Add the alias you typed, or clear it, before you save.')
    const saveButton = button(page, save)
    await field.fill('Bao')
    await expect(saveButton).toBeEnabled()
    await alias.fill('Bun')
    await expect(reason).toBeVisible()
    await expect(saveButton).toBeDisabled()
    await saveButton.press('Enter')
    await field.press('Enter')
    await expect(alias).toHaveValue('Bun')

    await alias.fill(' ')
    await expect(reason).toBeHidden()
    await expect(saveButton).toBeEnabled()
    await alias.fill('Bun')
    await alias.press('Enter')
    await expect(reason).toBeHidden()
    await saveButton.click()
    await expect(heading('Bao')(page)).toBeVisible()
    expect(sent).toMatchObject([{ name: 'Bao', aliases: ['Bun'] }])
  })

test('keeping your version of a profile waits for an alias typed but not added', async ({
  page,
}) => {
  const server = await dashboard(page)
  const [mochi] = server['/characters']
  const { profile } = forms
  await openForm(page, profile)
  const alias = page.getByRole('textbox', { name: 'Add an alias' })
  const keep = button(page, 'Keep my version')
  await profile.field(page).fill('Mine')
  mochi!.description = 'Theirs'
  await profile.save(page)
  await expect(keep).toBeEnabled()
  await alias.fill('Mo')
  await expect(keep).toBeDisabled()
  await keep.press('Enter')
  await expect(profile.field(page)).toHaveValue('Mine')
  await alias.press('Enter')
  await keep.click()
  await expect(heading('Mochi')(page)).toBeVisible()
  expect(mochi).toMatchObject({ description: 'Mine', aliases: ['Mo'] })
})

test('an alias typed before the list filled up elsewhere waits until there is room', async ({
  page,
}) => {
  const server = await dashboard(page)
  const [mochi] = server['/characters']
  const names = Array.from({ length: 20 }, (_, index) => `Name ${index}`)
  mochi!.aliases = names.slice(1)
  await openForm(page, forms.profile)
  const alias = page.getByRole('textbox', { name: 'Add an alias' })
  const added = page.getByRole('button', { name: /^Remove alias / })
  await alias.fill('Mo')
  mochi!.aliases = names
  await refocus(page, '/characters')
  await expect(added).toHaveCount(20)
  await alias.press('Enter')
  await expect(alias).toHaveValue('Mo')
  await expect(added).toHaveCount(20)

  await button(page, 'Remove alias Name 0').click()
  await alias.press('Enter')
  await expect(alias).toHaveValue('')
  await expect(button(page, 'Remove alias Mo')).toBeVisible()
})

test('Enter that confirms an input method composition does not add the alias yet', async ({
  page,
}) => {
  await dashboard(page)
  await openForm(page, forms.profile)
  const alias = page.getByRole('textbox', { name: 'Add an alias' })
  await alias.fill('麻糬')
  // Safari has already ended the composition by then and tells only with the key code.
  for (const composing of [{ isComposing: true }, { keyCode: 229 }]) {
    await alias.dispatchEvent('keydown', { key: 'Enter', bubbles: true, ...composing })
    await expect(alias).toHaveValue('麻糬')
  }
  await alias.press('Enter')
  await expect(button(page, 'Remove alias 麻糬')).toBeVisible()
})

test('a profile whose edits match what is saved has nothing to ask about', async ({ page }) => {
  const server = await dashboard(page)
  server['/collections'].push(collection('other', { name: 'Other' }))
  const [mochi] = server['/characters']
  Object.assign(mochi, { collectionIds: ['daily', 'other'], referenceStickerIds: ['cat', 'dog'] })
  await openForm(page, forms.profile)
  const chip = button(page, 'Daily replies')
  await chip.click()
  await expect(button(page, 'Discard changes')).toBeVisible()
  await chip.click()
  await expect(button(page, 'Cancel')).toBeVisible()

  // The same reference stickers, chosen in another order.
  await button(page, 'Choose stickers').click()
  const references = page.getByRole('dialog', { name: 'Choose reference stickers' })
  const cat = references.getByRole('checkbox', { name: catalogCode('catdigest') })
  await cat.click()
  await cat.click()
  await references.getByRole('button', { name: 'Use 2 stickers' }).click()
  await expect(references).toBeHidden()
  await expect(button(page, 'Cancel')).toBeVisible()

  // Another admin saves the same text.
  await forms.profile.field(page).fill('Likes naps')
  await expect(button(page, 'Discard changes')).toBeVisible()
  mochi.description = 'Likes naps'
  await refocus(page, '/characters')
  await expect(button(page, 'Cancel')).toBeVisible()
  await sidebar.go(page)
  await expect(sidebar.shows(page)).toBeVisible()
  await expect(question(page)).toBeHidden()
})

test('a change made by another admin asks nothing on its own', async ({ page }) => {
  const server = await dashboard(page)
  await page.goto('/#/queue')
  await openForm(page, forms.tags)
  server['/stickers'][0].manual_tags = ['ours', 'theirs']
  await refocus(page, '/stickers/sync')
  await expect(inspector(page).getByText('theirs')).toBeVisible()
  await anotherSticker.go(page)
  await expect(anotherSticker.shows(page)).toBeVisible()

  const [mochi] = server['/characters']
  await openForm(page, forms.variant)
  mochi.variants![0]!.visualFeatures = 'Their variant'
  await refocus(page, '/characters')
  await expect(forms.variant.field(page)).toHaveValue('Their variant')
  await page.getByRole('link', { name: 'Edit profile' }).click()

  mochi.description = 'Their description'
  await refocus(page, '/characters')
  await expect(forms.profile.field(page)).toHaveValue('Their description')
  await sidebar.go(page)
  await expect(sidebar.shows(page)).toBeVisible()

  await openForm(page, forms.note)
  server['/collections'][0].context = 'Their note'
  await refocus(page, '/collections')
  await expect(forms.note.field(page)).toHaveValue('Their note')
  await page.goBack()
  await expect(sidebar.shows(page)).toBeVisible()
  await expect(question(page)).toBeHidden()
})

const owner = { mode: 'telegram', account: { userId: '456', role: 'owner' } }
const signIn = (page: Page) => page.getByRole('link', { name: 'Sign in with Telegram' })
// What another tab of the dashboard sends.
const tell = (page: Page, message: 'check' | 'logout') =>
  page.evaluate((text) => new BroadcastChannel('stickoji:session').postMessage(text), message)

const endings: Record<string, (page: Page) => Promise<unknown>> = {
  'signing out': (page) => button(page, 'Sign out').click(),
  'an expired session': async (page) => {
    await fail(page, forms.profile.path, 401)
    await forms.profile.save(page)
  },
  'signing out elsewhere while Back asks': async (page) => {
    await page.goBack()
    await expect(question(page)).toBeVisible()
    await tell(page, 'logout')
  },
}
for (const [name, end] of Object.entries(endings))
  test(`${name} clears the page and its edits without asking`, async ({ page }) => {
    const server = await dashboard(page)
    server['/auth/session'] = owner
    await page.route(api + '/auth/logout', (route) => route.fulfill({ json: { ok: true } }))
    const warnings: string[] = []
    page.on('dialog', (dialog) => {
      warnings.push(dialog.type())
      return dialog.accept()
    })
    await page.goto('/#/queue')
    await openForm(page, forms.profile)
    await forms.profile.field(page).fill('Mine')
    await end(page)
    await expect(signIn(page)).toBeVisible()
    await expect(page.locator('dialog')).toHaveCount(0)
    await expect(page).toHaveURL('/')
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Sticker library' })).toBeVisible()
    await sidebar.go(page)
    await expect(sidebar.shows(page)).toBeVisible()
    expect(warnings).toEqual([])
  })

// Hides the page to check the account until the returned function runs.
async function checkAccount(page: Page) {
  const checked = await hold(page, '/auth/session')
  await tell(page, 'check')
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden()
  return checked
}

test('a check of the account keeps the edits, the question and the warning', async ({ page }) => {
  const server = await dashboard(page)
  server['/auth/session'] = owner
  const { profile } = forms
  await page.goto('/#/queue')
  await openForm(page, profile)
  await profile.field(page).fill('Mine')
  const warnings: string[] = []
  page.on('dialog', (dialog) => {
    warnings.push(dialog.type())
    return dialog.dismiss()
  })
  for (const when of ['before', 'during']) {
    if (when === 'before') await page.goBack()
    const checked = await checkAccount(page)
    if (when === 'during') await page.goBack()
    await page.close({ runBeforeUnload: true })
    await expect.poll(() => warnings.splice(0)).toEqual(['beforeunload'])
    checked()
    await keepEditing(page)
    await expect(page).toHaveURL('/' + profile.hash)
    await expect(profile.field(page)).toHaveValue('Mine')
    expect(await trail(page)).toEqual({ at: profile.hash, entries: ['#/queue', profile.hash] })
  }
})

// Lets a held request answer while the page is hidden to check the account.
async function answerDuringCheck(page: Page, path: string, answer: () => unknown) {
  const checked = await checkAccount(page)
  const answered = page.waitForResponse(api + path)
  await answer()
  await (await answered).finished()
  // The hidden page takes a moment to notice.
  await page.waitForTimeout(300)
  checked()
}

// Saves an edited profile and has the API accept it during a check of the account.
async function saveDuringCheck(page: Page, before = async () => {}, during = async () => {}) {
  const server = await dashboard(page)
  server['/auth/session'] = owner
  await page.goto('/#/queue')
  await openForm(page, forms.profile)
  await forms.profile.field(page).fill('Mine')
  const accept = await hold(page, forms.profile.path)
  await forms.profile.save(page)
  await before()
  await answerDuringCheck(page, forms.profile.path, () => during().then(accept))
}

test('a save that lands during a check of the account closes the form', async ({ page }) => {
  await saveDuringCheck(page)
  await expect(page).toHaveURL('/' + forms.variant.hash)
  await expect(page.getByText('Mine')).toBeVisible()
  await expect(question(page)).toBeHidden()
})

for (const [way, { go, to, shows }] of Object.entries({ 'a link': sidebar, Back: back }))
  test(`a save that lands during a check of the account lets ${way} go on`, async ({ page }) => {
    await saveDuringCheck(page, async () => {
      await go(page)
      await expect(question(page)).toBeVisible()
    })
    await expect(shows(page)).toBeVisible()
    await expect(page).toHaveURL('/' + to)
    await expect(question(page)).toBeHidden()
  })

test('Back during a check of the account goes on after a save that lands', async ({ page }) => {
  await saveDuringCheck(page, undefined, async () => void (await page.goBack()))
  await expect(back.shows(page)).toBeVisible()
  await expect(page).toHaveURL('/' + back.to)
  await expect(question(page)).toBeHidden()
})

// Names a new character on a dashboard that can check the account.
async function nameCharacter(page: Page, from: string) {
  const server = await dashboard(page)
  server['/auth/session'] = owner
  await page.goto('/' + from)
  const name = page.getByRole('textbox', { name: 'Name' })
  await name.fill('Bao')
  // The page is still loading, and that read must not pass for the answer to a save.
  await refocus(page, '/characters')
  return { name, saved: () => server['/characters'].map(({ id }) => id) }
}

// Saves what was named and has the API answer this path during a check of the account.
async function createDuringCheck(
  page: Page,
  path: string,
  { save = 'Save character', during = async () => {} } = {},
) {
  const answer = await hold(page, path)
  const sent = page.waitForRequest(api + path)
  await button(page, save).click()
  await sent
  await answerDuringCheck(page, path, () => during().then(answer))
}

for (const [where, from, to] of starts)
  test(`a new character that lands during a check opens ${where} and is saved once`, async ({
    page,
  }) => {
    const { name, saved } = await nameCharacter(page, from)
    await createDuringCheck(page, '/characters')
    await expect(page).toHaveURL('/' + to)
    await expect(name).toBeHidden()
    await expect(question(page)).toBeHidden()
    expect(saved()).toEqual(['mochi', 'bao'])
  })

test('a new character that lands during a check is linked to its sticker', async ({ page }) => {
  await nameCharacter(page, fromSticker)
  const linked = page.waitForRequest(api + '/characters/stickers')
  await createDuringCheck(page, '/characters')
  expect((await linked).postDataJSON()).toMatchObject({ characterId: 'bao', stickerIds: ['dog'] })
  await expect(anotherSticker.shows(page)).toBeVisible()
})

test('a sticker link that lands during a check opens the sticker', async ({ page }) => {
  await nameCharacter(page, fromSticker)
  await createDuringCheck(page, '/characters/stickers')
  await expect(anotherSticker.shows(page)).toBeVisible()
  await expect(page).toHaveURL('/' + anotherSticker.to)
})

test('a sticker link that fails during a check can be tried again', async ({ page }) => {
  const { saved } = await nameCharacter(page, fromSticker)
  const outage = await fail(page, '/characters/stickers')
  await createDuringCheck(page, '/characters/stickers')
  await expect(page.getByRole('main').getByRole('alert')).toContainText('“Bao” is saved')
  await outage.dispose()
  await button(page, 'Link again').click()
  await expect(anotherSticker.shows(page)).toBeVisible()
  expect(saved()).toEqual(['mochi', 'bao'])
})

// Names a new collection on a dashboard that can check the account.
async function nameCollection(page: Page) {
  const server = await dashboard(page)
  server['/auth/session'] = owner
  await page.goto('/#/queue')
  await page.goto('/#/collections')
  const name = page.getByRole('textbox', { name: 'Collection name', exact: true })
  await name.fill('Rainy days')
  // The page is still loading, and that read must not pass for the answer to a save.
  await refocus(page, '/collections')
  return { name, saved: () => server['/collections'].map(({ id }) => id) }
}

for (const [what, path] of [
  ['a new collection that is saved', '/collections'],
  ['a new collection whose refresh ends', '/scope'],
])
  test(`${what} during a check of the account opens`, async ({ page }) => {
    const { saved } = await nameCollection(page)
    await createDuringCheck(page, path, { save: 'Create' })
    await expect(page).toHaveURL('/#/collections?collection=rainy')
    await expect(heading('Rainy days')(page)).toBeVisible()
    expect(saved()).toEqual(['daily', 'rainy'])
  })

test('Back during a check of the account goes on after a new collection is saved', async ({
  page,
}) => {
  await nameCollection(page)
  const during = async () => void (await page.goBack())
  await createDuringCheck(page, '/collections', { save: 'Create', during })
  await expect(back.shows(page)).toBeVisible()
  await expect(page).toHaveURL('/' + back.to)
})

test('a new collection saved after the admin has left does not take them back', async ({
  page,
}) => {
  await nameCollection(page)
  const end = await hold(page, '/collections')
  const sent = page.waitForRequest(api + '/collections')
  await button(page, 'Create').click()
  await sent
  await page.goBack()
  await staysAt(page, back, '/collections', end)
})

test('a new collection refused during a check of the account says why', async ({ page }) => {
  const { name } = await nameCollection(page)
  await page.route(api + '/collections', (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    return route.fulfill({ status: 409, json: { error: 'Name already exists.' } })
  })
  await createDuringCheck(page, '/collections', { save: 'Create' })
  await expect(page.getByText('That name is already used.')).toBeVisible()
  await expect(name).toHaveValue('Rainy days')
  await expect(page).toHaveURL('/#/collections')
})

test('a new collection saved while a note is being written asks before it opens', async ({
  page,
}) => {
  const { name } = await nameCollection(page)
  const asked = await countQuestions(page)
  const accept = await hold(page, '/collections')
  await button(page, 'Create').click()
  // Saving empties the name, so nothing can be typed there until then.
  await expect(name).not.toBeEditable()
  await forms.note.open(page)
  const note = forms.note.field(page)
  await note.fill('Mine')
  accept()
  await keepEditing(page)
  await expect(note).toHaveValue('Mine')
  await expect(page).toHaveURL('/#/collections')
  // That name is taken now, so the form is ready for another.
  await expect(name).toHaveValue('')
  await expect(name).toBeEditable()

  // The answer still holds once the account is checked.
  const checked = await checkAccount(page)
  checked()
  await expect(note).toBeVisible()
  await page.waitForTimeout(100)
  expect(asked()).toBe(1)
})

// Opens the question about a paid AI draft for a new character.
async function askForDraft(page: Page) {
  const server = await dashboard(page)
  server['/auth/session'] = owner
  const draft = { aliases: [], species: 'Cat', description: 'Naps', visualFeatures: 'Round ears' }
  const answers = {
    '/characters/draft/preview': { estimatedMicros: 100 },
    '/characters/draft': { draft, costMicros: 100 },
  }
  for (const [path, json] of Object.entries(answers))
    await page.route(api + path, (route) => route.fulfill({ json }))
  await page.goto('/#/characters?character=new')
  await page.getByRole('textbox', { name: 'Name' }).fill('Bao')
  await button(page, 'Draft with AI…').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Estimated cost')
  return { dialog, generate: dialog.getByRole('button', { name: 'Generate draft' }) }
}

test('a draft that arrives during a check of the account still fills the form', async ({
  page,
}) => {
  const { dialog, generate } = await askForDraft(page)
  const answer = await hold(page, '/characters/draft')
  await generate.click()
  await answerDuringCheck(page, '/characters/draft', answer)
  await expect(page.getByRole('textbox', { name: 'Description' })).toHaveValue('Naps')
  await expect(dialog).toBeHidden()
})

test('a draft confirmed offline fails at once, and is paid for only when asked for again', async ({
  page,
}) => {
  const { dialog, generate } = await askForDraft(page)
  // Mocks answer offline too, unlike the network.
  const outage = await page.route(api + '/characters/draft', (route) => route.abort())
  await page.context().setOffline(true)
  await generate.click()
  await expect(dialog.getByRole('alert')).toHaveText('The local API is not reachable.')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()

  await outage.dispose()
  const later: string[] = []
  page.on('request', (request) => later.push(request.url()))
  const refreshed = page.waitForResponse(api + '/characters')
  await page.context().setOffline(false)
  await refreshed
  expect(later).not.toContain(api + '/characters/draft')

  await button(page, 'Draft with AI…').click()
  await generate.click()
  await expect(page.getByRole('textbox', { name: 'Description' })).toHaveValue('Naps')
})

test('leaving for another site shows only the warning of the browser', async ({ page }) => {
  await dashboard(page)
  await openForm(page, forms.profile)
  await forms.profile.field(page).fill('Mine')
  const warnings: string[] = []
  page.on('dialog', (dialog) => {
    warnings.push(dialog.type())
    return dialog.dismiss()
  })
  await page.evaluate(() => window.location.assign('/another-site'))
  await expect.poll(() => warnings).toEqual(['beforeunload'])
  await expect(question(page)).toBeHidden()
  await expect(page).toHaveURL('/' + forms.profile.hash)
  await expect(forms.profile.field(page)).toHaveValue('Mine')
})

// The next refresh brings a sticker that the library cannot show.
async function crash(page: Page, server: Awaited<ReturnType<typeof dashboard>>) {
  Object.assign(server['/stickers'][0], { digest: null })
  await refocus(page, '/stickers/sync')
}

test('a page that fails takes its edits along, so nothing asks or warns', async ({
  page,
  consoleErrors,
}) => {
  const server = await dashboard(page)
  await openForm(page, forms.tags)
  await forms.tags.field(page).fill('Mine')
  await crash(page, server)
  const main = page.getByRole('main')
  await expect(main.getByRole('alert')).toBeVisible()
  expect(consoleErrors.splice(0)).toHaveLength(1)
  server['/stickers'][0].digest = 'catdigest'
  // Reload would hang on the browser's warning.
  await main.getByRole('button', { name: 'Reload' }).click()
  await expect(forms.tags.field(page)).toHaveValue('')

  await forms.tags.field(page).fill('Mine')
  await crash(page, server)
  await expect(main.getByRole('alert')).toBeVisible()
  expect(consoleErrors.splice(0)).toHaveLength(1)
  await sidebar.go(page)
  await expect(sidebar.shows(page)).toBeVisible()
  await expect(question(page)).toBeHidden()
})

for (const [way, { go, to, shows }] of Object.entries({ 'a link': sidebar, Back: back }))
  test(`a page that fails while ${way} asks lets it go on`, async ({ page, consoleErrors }) => {
    const server = await dashboard(page)
    await page.goto('/#/queue')
    await openForm(page, forms.tags)
    await forms.tags.field(page).fill('Mine')
    await go(page)
    await expect(question(page)).toBeVisible()
    await crash(page, server)
    await expect(shows(page)).toBeVisible()
    await expect(page).toHaveURL('/' + to)
    await expect(question(page)).toBeHidden()
    expect(consoleErrors.splice(0)).toHaveLength(1)
  })

test('the keyboard alone reaches the question and both answers', async ({ page }) => {
  await dashboard(page)
  await page.goto('/#/library?sticker=cat')
  const tag = forms.tags.field(page)
  await tag.focus()
  await page.keyboard.type('Mine')
  const link = nav(page, 'Collections')
  await link.focus()
  await page.keyboard.press('Enter')
  await keepEditing(page, 'Enter')
  await expect(link).toBeFocused()
  await expect(tag).toHaveValue('Mine')
  await page.keyboard.press('Enter')
  await expect(question(page).getByRole('button', { name: 'Keep editing' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(question(page).getByRole('button', { name: 'Discard changes' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(sidebar.shows(page)).toBeVisible()
})

test.describe('on a phone in Traditional Chinese', () => {
  test.use({ locale: 'zh-TW', viewport: { width: 390, height: 844 } })

  test('leaving asks in the same language and fits the screen', async ({ page }) => {
    await dashboard(page)
    await page.goto('/' + forms.profile.hash)
    const description = page.getByRole('textbox', { name: '描述' })
    await description.fill('喜歡睡覺')
    const collections = page.getByRole('link', { name: '收藏集', exact: true })
    await collections.click()
    const asked = page.getByRole('dialog', { name: '要捨棄變更嗎？' })
    await expect(asked).toBeInViewport({ ratio: 1 })
    await asked.getByRole('button', { name: '繼續編輯' }).click()
    await expect(description).toHaveValue('喜歡睡覺')
    await collections.click()
    await asked.getByRole('button', { name: '捨棄變更' }).click()
    await expect(heading('收藏集')(page)).toBeVisible()
  })
})
