import type { Locator, Page, Route } from '@playwright/test'
import { hold } from './mock-api'
import { api, decideReviews, expect, settle, stickers, test } from './test'

// Characters get their own names and use the catalog the earlier specs built: "Daily replies"
// holds the cat and the penguin, and "Cats only" is empty. The simulated provider recognizes a
// character linked to a sticker's collections when its species and visual features match the
// sticker's scene, as Mochi's "cat" and "yellow" match the yellow cat.

type Sticker = { id: string; digest: string }
type Character = {
  id: string
  name: string
  aliases: string[]
  species: string
  avatarStickerId: string | null
  referenceStickerIds: string[]
  collectionIds: string[]
}
type Binding = {
  characterId: string
  stickerId: string
  inferred: boolean
  manual: string | null
  linked: boolean
}

const code = ({ digest }: Sticker) => digest.slice(0, 6)

async function read<T>(page: Page, path: string) {
  return (await (await page.request.get(`${api}${path}`)).json()) as T
}

const characterNamed = async (page: Page, name: string) =>
  (await read<Character[]>(page, '/characters')).find((character) => character.name === name)!

const names = async (page: Page) =>
  (await read<Character[]>(page, '/characters')).map((character) => character.name)

const collectionId = async (page: Page, name: string) =>
  (await read<{ id: string; name: string }[]>(page, '/collections')).find(
    (collection) => collection.name === name,
  )!.id

const jobCount = async (page: Page) => (await read<unknown[]>(page, '/jobs')).length

async function bindingOf(page: Page, character: Character, sticker: Sticker) {
  const all = await read<Binding[]>(page, '/characters/bindings')
  return all.find((row) => row.characterId === character.id && row.stickerId === sticker.id)
}

// The sticker with this lettering, in the named collection when one is given: two fixtures share
// the penguin's lettering.
async function withLettering(page: Page, lettering: string, collection?: string) {
  let allowed: string[] | undefined
  if (collection) {
    const scope = await page.request.post(`${api}/scope`, {
      data: { collections: [await collectionId(page, collection)] },
    })
    allowed = (await scope.json()).stickerIds
  }
  const all = await stickers(page)
  const rows = await Promise.all(
    all.map(async (sticker) => {
      const history = await (
        await page.request.post(`${api}/stickers/history`, { data: { id: sticker.id } })
      ).json()
      return { sticker, text: history[0]?.data.text as string | undefined }
    }),
  )
  return rows.find(
    (row) => row.text === lettering && (!allowed || allowed.includes(row.sticker.id)),
  )!.sticker
}

// Records the JSON bodies the page posts to one API path.
function bodiesTo(page: Page, path: string) {
  const bodies: Record<string, unknown>[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === `/api${path}`)
      bodies.push(request.postDataJSON())
  })
  return bodies
}

// A profile made through the API, which a test then changes the way another tab would.
async function createCharacter(page: Page, name: string, aliases: string[] = []) {
  const response = await page.request.post(`${api}/characters`, {
    data: {
      name,
      aliases,
      species: '',
      description: '',
      visualFeatures: '',
      avatarStickerId: null,
      referenceStickerIds: [],
      collectionIds: [],
    },
  })
  expect(response.ok()).toBe(true)
  return (await response.json()) as Character
}

const updateCharacter = (page: Page, data: Partial<Character> & { id: string }) =>
  page.request.post(`${api}/characters/update`, { data })

const deleteCharacter = (page: Page, character: Character) =>
  page.request.post(`${api}/characters/delete`, { data: { id: character.id } })

const bindStickers = (page: Page, character: Character, list: Sticker[], mode: string) =>
  page.request.post(`${api}/characters/stickers`, {
    data: { characterId: character.id, stickerIds: list.map((sticker) => sticker.id), mode },
  })

// The tab comes back to the front, which refreshes what it shows.
const refocus = (page: Page) =>
  page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))

// The tab comes back to the front and the characters refresh. Two frames later, anything the
// refreshed lists change has rendered.
async function refocusCharacters(page: Page) {
  const refreshed = ['**/api/characters', '**/api/characters/bindings'].map((url) =>
    page.waitForResponse(url),
  )
  await refocus(page)
  for (const response of await Promise.all(refreshed)) await response.finished()
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  )
}

// The warning that characters changed after a search.
const staleCharacters = (page: Page) =>
  page.getByRole('status').filter({ hasText: 'Characters changed since this search.' })

// A failure the local API does not produce on its own, so these answers are simulated.
const failWith = (error: string) => (route: Route) =>
  route.fulfill({ status: 500, json: { error } })

// A linked character's row in the inspector, found by the link to its profile.
const identityRow = (inspector: Locator, name: string) =>
  inspector
    .getByRole('listitem')
    .filter({ has: inspector.page().getByRole('link', { name, exact: true }) })

const openCollection = async (page: Page, name: string) =>
  page.goto(`/#/collections?collection=${await collectionId(page, name)}`)

test('a character can start from its name alone', async ({ page }) => {
  const drafts = bodiesTo(page, '/characters/draft')
  await page.goto('/#/characters')
  await expect(
    page.getByRole('heading', { level: 1, name: 'Characters', exact: true }),
  ).toBeVisible()
  await expect(page.getByText('No characters yet')).toBeVisible()
  await page.getByRole('main').getByRole('link', { name: 'New character' }).first().click()
  const save = page.getByRole('button', { name: 'Save character' })
  await expect(save).toBeDisabled()
  await page.getByLabel('Name', { exact: true }).fill('Tofu')
  await save.click()
  await expect(page.getByRole('heading', { level: 1, name: 'Tofu', exact: true })).toBeVisible()
  await expect(page.getByText('No description yet.')).toBeVisible()

  await page.getByRole('link', { name: 'All characters' }).click()
  const card = page.getByRole('link', { name: /^Tofu/ })
  await expect(card).toContainText('Not in a collection')
  const search = page.getByPlaceholder('Search by name, alias or species')
  await search.fill('TOF')
  await expect(card).toBeVisible()
  await search.fill('nobody')
  await expect(page.getByText('No characters match these filters.')).toBeVisible()
  expect(drafts).toEqual([])
})

test('an AI draft is confirmed first, fills only the form and can be discarded', async ({
  page,
}) => {
  const cat = await withLettering(page, 'ごろごろ')
  const drafts = bodiesTo(page, '/characters/draft')
  await page.goto('/#/characters?character=new')
  const start = page.getByRole('button', { name: 'Draft with AI…' })
  await expect(start).toBeDisabled()
  await expect(page.getByText('Enter a name first.')).toBeVisible()
  await page.getByLabel('Name', { exact: true }).fill('Mochi')
  await expect(start).toBeEnabled()

  await page.getByRole('button', { name: 'Choose stickers' }).click()
  const picker = page.getByRole('dialog', { name: 'Choose reference stickers' })
  await expect(picker.getByRole('button', { name: 'Use 0 stickers' })).toBeDisabled()
  await picker.getByRole('checkbox', { name: code(cat) }).click()
  await expect(picker).toContainText('1 of 8 selected')
  await picker.getByRole('button', { name: 'Use 1 sticker' }).click()
  await expect(picker).toBeHidden()

  // A value typed before the draft is replaced only after a warning, and comes back on discard.
  await page.getByLabel('Species').fill('Cat')
  await start.click()
  const dialog = page.getByRole('dialog', { name: 'Draft a profile for “Mochi”?' })
  await expect(dialog).toContainText('Estimated cost up to $')
  await expect(dialog).toContainText(
    'The draft replaces the aliases, species, description and visual features you entered.',
  )
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  expect(drafts).toEqual([])

  await start.click()
  // A quick second activation does not pay for a second draft, and Escape waits for this one,
  // however often it is pressed.
  const answer = await hold(page, '/characters/draft')
  await dialog.getByRole('button', { name: 'Generate draft' }).dblclick()
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeDisabled()
  for (let press = 0; press < 3; press += 1) await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()
  answer()
  await expect(
    page.getByText(/^Draft added to the profile\. Review it before you save\./),
  ).toBeVisible()
  expect(drafts).toHaveLength(1)
  expect(drafts[0]).toEqual({ name: 'Mochi', collectionIds: [], confirmed: true })
  await expect(page.getByLabel('Species')).toHaveValue('cat')
  await expect(page.getByLabel('Visual features')).toHaveValue('yellow')
  await expect(page.getByLabel('Description')).toHaveValue('Simulated character profile.')
  expect(await names(page)).not.toContain('Mochi')

  const discard = page.getByRole('button', { name: 'Discard draft' })
  await expect(discard).toBeFocused()
  await discard.click()
  await expect(page.getByLabel('Species')).toHaveValue('Cat')
  await expect(page.getByLabel('Visual features')).toHaveValue('')
  await expect(start).toBeFocused()

  await page.getByLabel('Visual features').fill('yellow')
  await page.getByRole('button', { name: 'Save character' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Mochi', exact: true })).toBeVisible()
  expect(drafts).toHaveLength(1)
})

test('the avatar and references are chosen from the library and reviewed before use', async ({
  page,
}) => {
  const cat = await withLettering(page, 'ごろごろ')
  const penguin = await withLettering(page, '謝謝你')
  const mochi = await characterNamed(page, 'Mochi')
  await page.goto(`/#/characters?character=${mochi.id}`)
  await page.getByRole('link', { name: 'Edit profile' }).click()

  await page.getByRole('button', { name: 'Choose sticker', exact: true }).click()
  const avatar = page.getByRole('dialog', { name: 'Choose the avatar' })
  const useAvatar = avatar.getByRole('button', { name: 'Use as avatar' })
  await expect(useAvatar).toBeDisabled()
  await avatar.getByRole('radio', { name: code(penguin) }).click()
  await avatar.getByRole('radio', { name: code(cat) }).click()
  await expect(avatar.getByRole('radio', { checked: true })).toHaveCount(1)
  await expect(avatar.getByRole('radio', { name: code(cat) })).toBeChecked()
  await useAvatar.click()
  await expect(avatar).toBeHidden()

  await page.getByRole('button', { name: 'Choose stickers' }).click()
  const references = page.getByRole('dialog', { name: 'Choose reference stickers' })
  await expect(references.getByRole('checkbox', { name: code(cat) })).toBeChecked()
  await references.getByRole('checkbox', { name: code(penguin) }).click()
  await expect(references).toContainText('2 of 8 selected')
  // The chosen stickers are listed for review, and one can leave from there too.
  await references.getByRole('button', { name: `Remove ${code(penguin)}` }).click()
  await expect(references.getByRole('checkbox', { name: code(penguin) })).not.toBeChecked()
  await references.getByRole('button', { name: 'Use 1 sticker' }).click()

  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Mochi', exact: true })).toBeVisible()
  const saved = await characterNamed(page, 'Mochi')
  expect(saved.avatarStickerId).toBe(cat.id)
  expect(saved.referenceStickerIds).toEqual([cat.id])
})

test('a character can belong to several collections', async ({ page }) => {
  for (const name of ['Daily replies', 'Cats only']) {
    await openCollection(page, name)
    const panel = page.getByRole('region', { name: 'Characters' })
    await panel.getByRole('button', { name: 'Link character' }).click()
    await panel.getByRole('button', { name: 'Link Mochi' }).click()
    await expect(panel.getByRole('button', { name: 'Unlink Mochi' })).toBeVisible()
  }
  const mochi = await characterNamed(page, 'Mochi')
  await page.goto(`/#/characters?character=${mochi.id}`)
  for (const name of ['Daily replies', 'Cats only'])
    await expect(page.getByRole('main').getByRole('link', { name, exact: true })).toBeVisible()

  await page.goto('/#/characters')
  await page.getByRole('button', { name: /^Cats only/ }).click()
  await expect(page.getByRole('link', { name: /^Mochi/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /^Tofu/ })).toHaveCount(0)
})

test('analysis uses text profiles without sending reference stickers and links what it recognizes', async ({
  page,
}) => {
  const cat = await withLettering(page, 'ごろごろ')
  const mochi = await characterNamed(page, 'Mochi')
  const previews = bodiesTo(page, '/analysis/preview')
  const confirms = bodiesTo(page, '/analysis/confirm')
  await openCollection(page, 'Daily replies')
  await page.getByRole('button', { name: 'Reanalyze… Daily replies' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Reanalyze “Daily replies”?' })
  await expect(dialog.getByRole('switch')).toHaveCount(0)
  await expect.poll(() => previews.length).toBe(1)
  expect(previews[0]).not.toHaveProperty('useCharacterImages')
  await dialog.getByRole('button', { name: 'Reanalyze', exact: true }).click()
  await expect(dialog).toBeHidden()
  expect(confirms).toHaveLength(1)
  expect(confirms[0]).not.toHaveProperty('useCharacterImages')
  await settle(page)

  // Each reanalysis waits for review. The cat's proposal names Mochi, so it is published whole;
  // the collection's other proposals are approved as they are.
  await page.goto(`/#/library?sticker=${cat.id}`)
  await page.getByRole('complementary').getByRole('link', { name: 'Review proposal' }).click()
  const review = page.getByRole('dialog', { name: 'Review analysis' })
  const characters = review
    .getByRole('region', { name: 'Changed' })
    .getByRole('group', { name: 'Characters' })
  await expect(
    characters.getByRole('radio', { name: 'Current version' }),
  ).toHaveAccessibleDescription('cat · Unidentified')
  await expect(characters.getByRole('radio', { name: 'Proposal' })).toBeChecked()
  await expect(characters.getByRole('radio', { name: 'Proposal' })).toHaveAccessibleDescription(
    'Mochi',
  )
  await review.getByRole('button', { name: 'Publish proposal' }).click()
  await expect(review).toContainText('now uses the new version.')
  await review.getByRole('button', { name: 'Close' }).last().click()
  await expect(review).toBeHidden()
  expect(await decideReviews(page, 'accept')).toBeGreaterThan(0)
  await settle(page)

  await page.goto(`/#/library?sticker=${cat.id}`)
  const row = identityRow(page.getByRole('complementary'), 'Mochi')
  await expect(row).toContainText('AI match')
  // The analysis names Mochi as well, and that name previews her too.
  const named = page
    .getByRole('complementary')
    .getByRole('definition')
    .getByRole('link', { name: 'Mochi', exact: true })
    .first()
  await expect(named).toHaveAttribute('href', `#/characters?character=${mochi.id}`)
  await named.hover()
  const preview = page.getByRole('tooltip')
  await expect(preview).toContainText('yellow')
  await expect(named).toHaveAttribute('aria-describedby', (await preview.getAttribute('id')) ?? '')
  expect(await bindingOf(page, mochi, cat)).toMatchObject({
    inferred: true,
    manual: null,
    linked: true,
  })
})

test('a manual correction survives reanalysis and the AI result can come back', async ({
  page,
}) => {
  const cat = await withLettering(page, 'ごろごろ')
  const mochi = await characterNamed(page, 'Mochi')
  await page.goto(`/#/library?sticker=${cat.id}`)
  const inspector = page.getByRole('complementary')
  const row = identityRow(inspector, 'Mochi')
  await row.getByRole('button', { name: 'Remove Mochi from this sticker' }).click()
  await expect(row).toContainText('Removed by you')

  await inspector.getByRole('button', { name: 'Reanalyze…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Request a paid reanalysis?' })
  await dialog.getByRole('button', { name: 'Reanalyze', exact: true }).click()
  // A fast worker may have finished before the confirmation response renders.
  await expect(inspector.getByRole('link', { name: 'Review proposal' })).toBeVisible()
  await settle(page)
  // The proposal matches the current analysis. Publishing it still keeps the correction.
  await inspector.getByRole('link', { name: 'Review proposal' }).click()
  const review = page.getByRole('dialog', { name: 'Review analysis' })
  await review.getByRole('button', { name: 'Publish proposal' }).click()
  await expect(review.getByText('Embedded.')).toBeVisible()
  await review.getByRole('button', { name: 'Close' }).last().click()
  // The sheet leaves the link once it has closed.
  await expect(page).not.toHaveURL(/analysis=/)
  await page.reload()
  await expect(row).toContainText('Removed by you')
  expect(await bindingOf(page, mochi, cat)).toMatchObject({
    inferred: true,
    manual: 'exclude',
    linked: false,
  })

  await row.getByRole('button', { name: 'Use the AI result for Mochi' }).click()
  await expect(row).toContainText('AI match')
  expect(await bindingOf(page, mochi, cat)).toMatchObject({ manual: null, linked: true })
})

test('unlinking a character from a collection keeps its stickers and queues nothing', async ({
  page,
}) => {
  const cat = await withLettering(page, 'ごろごろ')
  const mochi = await characterNamed(page, 'Mochi')
  const jobs = await jobCount(page)
  await openCollection(page, 'Daily replies')
  const panel = page.getByRole('region', { name: 'Characters' })
  await panel.getByRole('button', { name: 'Unlink Mochi' }).click()
  await expect(panel.getByRole('status')).toContainText(
    'Mochi is no longer suggested here. Its stickers in this collection keep the character.',
  )
  expect(await bindingOf(page, mochi, cat)).toMatchObject({ linked: true })
  expect(await jobCount(page)).toBe(jobs)

  // Taking the character off those stickers is a separate step that asks first.
  await panel.getByRole('button', { name: 'Remove from stickers…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Remove Mochi from stickers?' })
  await expect(dialog.getByRole('button', { name: 'Remove from 0 stickers' })).toBeDisabled()
  await dialog.getByRole('checkbox', { name: code(cat) }).click()
  await dialog.getByRole('button', { name: 'Remove from 1 sticker' }).click()
  await expect(dialog).toBeHidden()
  await expect.poll(async () => (await bindingOf(page, mochi, cat))?.manual).toBe('exclude')
  expect(await jobCount(page)).toBe(jobs)

  // The profile keeps the sticker among those removed by you, ready to restore.
  await page.goto(`/#/characters?character=${mochi.id}`)
  await page.getByRole('button', { name: `Use the AI result for ${code(cat)}` }).click()
  await expect.poll(async () => (await bindingOf(page, mochi, cat))?.linked).toBe(true)
})

test('unidentified characters wait for a decision and a newer analysis is caught', async ({
  page,
}) => {
  const jobs = await jobCount(page)
  const before = await names(page)
  const daily = await withLettering(page, '謝謝你', 'Daily replies')
  await page.goto('/#/library')
  await page.getByRole('button', { name: /^Unidentified characters/ }).click()
  await expect(page.getByText(/^Analysis saw characters it could not match/)).toBeVisible()
  // The cat's character was recognized, so only penguins wait.
  await expect(page.getByRole('button', { name: /ごろごろ/ })).toHaveCount(0)
  const penguin = page.getByRole('button', { name: new RegExp(`^${code(daily)}`) })
  await penguin.click()
  const inspector = page.getByRole('complementary')
  await expect(inspector).toContainText('Analysis found “penguin” but could not match a character.')

  await inspector.getByRole('button', { name: 'Add character' }).click()
  await inspector.getByRole('button', { name: 'Link Tofu' }).click()
  await expect(identityRow(inspector, 'Tofu')).toContainText('Added by you')

  // The API refuses a review of a revision that changed meanwhile; this answer is simulated.
  await page.route('**/api/characters/review', (route) =>
    route.fulfill({ status: 409, json: { error: 'The revision changed.' } }),
  )
  const mark = inspector.getByRole('button', { name: 'Mark as reviewed' })
  await mark.click()
  await expect(
    inspector.getByText('This sticker has a newer analysis. Review its subjects again.'),
  ).toBeVisible()
  await page.unroute('**/api/characters/review')
  await mark.click()
  await expect(inspector.getByText('Marked as reviewed.')).toBeVisible()
  await expect(penguin).toHaveCount(0)
  expect(await names(page)).toEqual(before)
  expect(await jobCount(page)).toBe(jobs)
})

test('search requires every chosen character within the chosen collections', async ({ page }) => {
  const mochi = await characterNamed(page, 'Mochi')
  const tofu = await characterNamed(page, 'Tofu')
  const searches = bodiesTo(page, '/search')
  await page.goto('/#/search')
  await page.getByRole('button', { name: 'Daily replies', exact: true }).click()
  const picker = page.getByRole('group', { name: 'Characters' })
  const query = page.getByPlaceholder('Search query, in any language')
  const run = page.getByRole('button', { name: 'Run Description', exact: true })
  const description = page.getByRole('region', { name: 'Description', exact: true })

  await query.fill('penguin')
  await run.click()
  await expect(description.getByRole('button', { name: /謝謝你/ })).toBeVisible()
  expect(searches.at(-1)).not.toHaveProperty('characterIds')

  await picker.getByRole('button', { name: /^Mochi/ }).click()
  await expect(picker).toContainText('1 sticker shows every selected character.')
  await run.click()
  await expect(description).toContainText('No matches in the selected collections.')
  expect(searches.at(-1)).toMatchObject({ characterIds: [mochi.id] })
  await query.fill('cat')
  await run.click()
  await expect(description.getByRole('button', { name: /ごろごろ/ })).toBeVisible()

  // No sticker shows both, so both together find nothing.
  await picker.getByRole('button', { name: /^Tofu/ }).click()
  await expect(picker).toContainText('0 stickers show every selected character.')
  await run.click()
  await expect(description).toContainText('No matches in the selected collections.')
  expect([...(searches.at(-1)!.characterIds as string[])].sort()).toEqual(
    [mochi.id, tofu.id].sort(),
  )

  // A collection without their stickers offers neither.
  await page.getByRole('button', { name: 'Daily replies', exact: true }).click()
  await page.getByRole('button', { name: 'Cats only', exact: true }).click()
  await expect(picker).toContainText('No linked character appears in the selected collections.')
  await expect(picker.getByRole('button')).toHaveCount(0)
})

test('the agent trace shows a character search', async ({ page }) => {
  const mochi = await characterNamed(page, 'Mochi')
  // The simulated agent never calls the character tool, so the test adds that call to a real
  // answer.
  await page.route('**/api/search', async (route) => {
    const response = await route.fetch()
    const body = await response.json()
    for (const panel of body.panels)
      if (panel.mode === 'agent')
        panel.tools = [
          { mode: 'character', query: 'Mochi', status: 'ok', count: 1 },
          ...panel.tools,
        ]
    await route.fulfill({ response, json: body })
  })
  const id = await collectionId(page, 'Daily replies')
  await page.goto(`/#/search?in=${id}&q=cat&ch=${mochi.id}`)
  await expect(page.getByRole('button', { name: /^Mochi/ })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Run Agent', exact: true }).click()
  const agent = page.getByRole('region', { name: 'Agent', exact: true })
  await expect(agent.getByRole('button', { name: /ごろごろ/ })).toBeVisible()
  const call = agent.getByRole('listitem').filter({ hasText: 'Mochi' }).first()
  await expect(call).toContainText('Character')
  await expect(call).toContainText('1 result')
})

test('saving an edit keeps what another tab changed, and asks before replacing the same field', async ({
  page,
}) => {
  const pip = await createCharacter(page, 'Pip')
  const cats = await collectionId(page, 'Cats only')
  const updates = bodiesTo(page, '/characters/update')
  const edit = `/#/characters?character=${pip.id}&edit=profile`
  const species = page.getByLabel('Species')
  const save = page.getByRole('button', { name: 'Save changes' })
  const profile = page.getByRole('heading', { level: 1, name: 'Pip', exact: true })

  // Another tab links Pip to a collection while this form changes only the species. The form
  // shows the new link and leaves it alone.
  await page.goto(edit)
  await species.fill('Mouse')
  await updateCharacter(page, { id: pip.id, collectionIds: [cats] })
  await refocus(page)
  const chip = page.getByRole('group', { name: 'Collections' }).getByRole('button', {
    name: 'Cats only',
  })
  await expect(chip).toHaveAttribute('aria-pressed', 'true')
  await save.click()
  await expect(profile).toBeVisible()
  expect(updates).toEqual([{ id: pip.id, species: 'Mouse' }])
  expect(await characterNamed(page, 'Pip')).toMatchObject({
    species: 'Mouse',
    collectionIds: [cats],
  })

  // Both change the species: saving waits until one version is chosen.
  await page.goto(edit)
  await species.fill('Hamster')
  await updateCharacter(page, { id: pip.id, species: 'Rabbit' })
  await refocus(page)
  const conflict = page.getByRole('status').filter({ hasText: 'also changed somewhere else' })
  await expect(conflict).toContainText('Species also changed')
  await expect(save).toHaveAttribute('aria-disabled', 'true')
  await species.press('Enter')
  await conflict.getByRole('button', { name: 'Keep my version' }).click()
  await expect(profile).toBeVisible()
  expect(updates).toEqual([
    { id: pip.id, species: 'Mouse' },
    { id: pip.id, species: 'Hamster' },
  ])

  // Or the form takes the saved version, and then has nothing left to save.
  await page.goto(edit)
  await species.fill('Gerbil')
  await updateCharacter(page, { id: pip.id, species: 'Vole' })
  await refocus(page)
  await conflict.getByRole('button', { name: 'Use the saved version' }).click()
  await expect(species).toHaveValue('Vole')
  await expect(conflict).toBeHidden()
  await expect(save).toBeDisabled()
  expect(updates).toHaveLength(2)
  expect(await characterNamed(page, 'Pip')).toMatchObject({
    species: 'Vole',
    collectionIds: [cats],
  })
  await deleteCharacter(page, pip)
})

test('a new profile stays saved when its sticker link fails, and only the link is retried', async ({
  page,
}) => {
  const cat = await withLettering(page, 'ごろごろ')
  const creates = bodiesTo(page, '/characters')
  const drafts = bodiesTo(page, '/characters/draft')
  const links = bodiesTo(page, '/characters/stickers')
  await page.route('**/api/characters/stickers', failWith('The link could not be saved.'))
  await page.goto(`/#/characters?character=new&sticker=${cat.id}`)
  await page.getByLabel('Name', { exact: true }).fill('Pip')
  await expect(
    page.getByRole('checkbox', { name: `Link sticker ${code(cat)} to this character` }),
  ).toBeChecked()
  await page.getByRole('button', { name: 'Save character' }).click()

  const failure = page.getByRole('alert').filter({ hasText: '“Pip” is saved' })
  await expect(failure).toContainText(`sticker ${code(cat)} could not be linked to it.`)
  const again = failure.getByRole('button', { name: 'Link again' })
  await expect(again).toBeFocused()
  await expect(page.getByRole('button', { name: 'Save character' })).toHaveCount(0)
  await expect(page.getByLabel('Name', { exact: true })).toBeDisabled()
  await expect(page).toHaveURL(/character=new/)

  await page.unroute('**/api/characters/stickers')
  await again.click()
  await expect(page).toHaveURL(new RegExp(`#/library\\?sticker=${cat.id}$`))
  const pip = await characterNamed(page, 'Pip')
  expect(await bindingOf(page, pip, cat)).toMatchObject({ manual: 'include', linked: true })
  expect(creates).toHaveLength(1)
  expect(links).toHaveLength(2)
  expect(drafts).toEqual([])
  expect((await names(page)).filter((name) => name === 'Pip')).toHaveLength(1)
  await deleteCharacter(page, pip)
})

test('search results go stale when the stickers with a chosen character change', async ({
  page,
}) => {
  const pip = await createCharacter(page, 'Pip')
  const cat = await withLettering(page, 'ごろごろ')
  const penguin = await withLettering(page, '謝謝你', 'Daily replies')
  await bindStickers(page, pip, [cat, penguin], 'include')
  const id = await collectionId(page, 'Daily replies')
  const searches = bodiesTo(page, '/search')
  await page.goto(`/#/search?in=${id}&q=${encodeURIComponent('cat penguin')}&ch=${pip.id}`)
  const picker = page.getByRole('group', { name: 'Characters' })
  const description = page.getByRole('region', { name: 'Description', exact: true })
  const lettering = page.getByRole('region', { name: 'Lettering', exact: true })
  const rows = description.getByRole('button', { name: /ごろごろ|謝謝你/ })
  await expect(picker).toContainText('2 stickers show every selected character.')
  await page.getByRole('button', { name: 'Run Description', exact: true }).click()
  await expect(rows).toHaveCount(2)
  await page.getByRole('button', { name: 'Run Lettering', exact: true }).click()
  await expect(lettering).toContainText('No matches in the selected collections.')

  // Pip is taken off the penguin elsewhere. The results stay, marked out of date, and nothing
  // runs again on its own.
  await bindStickers(page, pip, [penguin], 'exclude')
  await refocus(page)
  await expect(picker).toContainText('1 sticker shows every selected character.')
  const stale = staleCharacters(page)
  await expect(stale).toBeVisible()
  await expect(rows).toHaveCount(2)
  expect(searches).toHaveLength(2)

  // Running one method again starts over, so no lane keeps results from before the change.
  await page.getByRole('button', { name: 'Run Description', exact: true }).click()
  await expect(description.getByRole('button', { name: /ごろごろ/ })).toBeVisible()
  await expect(rows).toHaveCount(1)
  await expect(lettering).toContainText('Not run for this query yet.')
  await expect(stale).toBeHidden()
  expect(searches).toHaveLength(3)
  await deleteCharacter(page, pip)
})

// Search narrows a query by any character name or alias it mentions, as it does for a chosen
// character, so those results go out of date the same way with no character chosen.
for (const [kind, query] of [
  ['name', 'Biscuit'],
  ['alias', 'Bun'],
] as const)
  test(`a search by a character's ${kind}, with no character chosen, goes stale when its stickers change`, async ({
    page,
  }) => {
    const biscuit = await createCharacter(page, 'Biscuit', ['Bun'])
    const cat = await withLettering(page, 'ごろごろ')
    const penguin = await withLettering(page, '謝謝你', 'Daily replies')
    await bindStickers(page, biscuit, [cat, penguin], 'include')
    const id = await collectionId(page, 'Daily replies')
    const searches = bodiesTo(page, '/search')
    await page.goto(`/#/search?in=${id}&q=${query}`)
    const chip = page
      .getByRole('group', { name: 'Characters' })
      .getByRole('button', { name: /^Biscuit/ })
    const description = page.getByRole('region', { name: 'Description', exact: true })
    const agent = page.getByRole('region', { name: 'Agent', exact: true })
    const found = (lane: Locator) => lane.getByRole('button', { name: /ごろごろ|謝謝你/ })
    const stale = staleCharacters(page)
    await expect(chip).toHaveAttribute('aria-pressed', 'false')
    await expect(chip).toHaveText(/2$/)
    await page.getByRole('button', { name: 'Run Description', exact: true }).click()
    await expect(found(description)).toHaveCount(2)
    await page.getByRole('button', { name: 'Run Agent', exact: true }).click()
    await expect(found(agent)).toHaveCount(2)
    await expect(found(description)).toHaveCount(2)
    expect(searches).toHaveLength(2)
    for (const body of searches) expect(body).not.toHaveProperty('characterIds')

    // A refresh that changes nothing leaves the results current.
    await refocusCharacters(page)
    await expect(stale).toBeHidden()

    // Biscuit is taken off the penguin elsewhere. Both lanes keep their results, marked out of
    // date, and nothing runs again on its own.
    await bindStickers(page, biscuit, [penguin], 'exclude')
    await refocusCharacters(page)
    await expect(chip).toHaveText(/1$/)
    await expect(stale).toBeVisible()
    await expect(found(description)).toHaveCount(2)
    await expect(found(agent)).toHaveCount(2)
    expect(searches).toHaveLength(2)

    // Running one method again starts over, so the agent's lane drops its results from before.
    await page.getByRole('button', { name: 'Run Description', exact: true }).click()
    await expect(description.getByRole('button', { name: /ごろごろ/ })).toBeVisible()
    await expect(found(description)).toHaveCount(1)
    await expect(agent).toContainText('Not run for this query yet.')
    await expect(found(agent)).toHaveCount(0)
    await expect(stale).toBeHidden()
    expect(searches).toHaveLength(3)
    expect(searches.at(-1)).not.toHaveProperty('characterIds')
    await deleteCharacter(page, biscuit)
  })

// Search reads the names and aliases of every profile, so a profile on no sticker still changes
// what a query that mentions its alias finds: an alias two profiles share finds nothing.
test('a search by an alias goes stale when a profile with no stickers shares it, and again once it no longer does', async ({
  page,
}) => {
  const dumpling = await createCharacter(page, 'Dumpling', ['Dango'])
  const taro = await createCharacter(page, 'Taro')
  const cat = await withLettering(page, 'ごろごろ')
  const penguin = await withLettering(page, '謝謝你', 'Daily replies')
  await bindStickers(page, dumpling, [cat, penguin], 'include')
  const id = await collectionId(page, 'Daily replies')
  const searches = bodiesTo(page, '/search')
  await page.goto(`/#/search?in=${id}&q=Dango`)
  const picker = page.getByRole('group', { name: 'Characters' })
  const description = page.getByRole('region', { name: 'Description', exact: true })
  const agent = page.getByRole('region', { name: 'Agent', exact: true })
  const found = (lane: Locator) => lane.getByRole('button', { name: /ごろごろ|謝謝你/ })
  const run = (mode: string) =>
    page.getByRole('button', { name: `Run ${mode}`, exact: true }).click()
  const stale = staleCharacters(page)
  await expect(picker.getByRole('button', { name: /^Dumpling/ })).toHaveText(/2$/)
  await run('Description')
  await expect(found(description)).toHaveCount(2)
  await run('Agent')
  await expect(found(agent)).toHaveCount(2)
  expect(searches).toHaveLength(2)

  // A refresh that changes nothing leaves the results current.
  await refocusCharacters(page)
  await expect(stale).toBeHidden()

  // Taro, on no sticker, takes the alias elsewhere. Both lanes keep their results, marked out of
  // date through another refresh that changes nothing, and nothing runs again on its own. Taro
  // is still no choice in these collections.
  expect((await updateCharacter(page, { id: taro.id, aliases: ['Dango'] })).ok()).toBe(true)
  await refocusCharacters(page)
  await expect(stale).toBeVisible()
  await refocusCharacters(page)
  await expect(stale).toBeVisible()
  await expect(found(description)).toHaveCount(2)
  await expect(found(agent)).toHaveCount(2)
  await expect(picker.getByRole('button', { name: /^Taro/ })).toHaveCount(0)
  expect(searches).toHaveLength(2)

  // Running one method again starts over: the shared alias finds nothing, and the agent's lane
  // drops its results from before.
  await run('Description')
  await expect(description).toContainText('No matches in the selected collections.')
  await expect(found(description)).toHaveCount(0)
  await expect(agent).toContainText('Not run for this query yet.')
  await expect(stale).toBeHidden()
  expect(searches).toHaveLength(3)

  // Taro gives the alias up. The empty result is out of date in its turn, and running again
  // finds both stickers.
  expect((await updateCharacter(page, { id: taro.id, aliases: [] })).ok()).toBe(true)
  await refocusCharacters(page)
  await expect(stale).toBeVisible()
  expect(searches).toHaveLength(3)
  await run('Description')
  await expect(found(description)).toHaveCount(2)
  await expect(stale).toBeHidden()
  expect(searches).toHaveLength(4)
  for (const body of searches) expect(body).not.toHaveProperty('characterIds')
  await deleteCharacter(page, taro)
  await deleteCharacter(page, dumpling)
})

test('a character filter from a link waits for a retry when characters fail to load', async ({
  page,
}) => {
  const mochi = await characterNamed(page, 'Mochi')
  const id = await collectionId(page, 'Daily replies')
  const searches = bodiesTo(page, '/search')
  const fail = failWith('Bindings are unavailable.')
  await page.route('**/api/characters/bindings', fail)
  await page.goto(`/#/search?in=${id}&q=cat&ch=${mochi.id}`)
  const picker = page.getByRole('group', { name: 'Characters' })
  const failure = picker.getByRole('alert')
  const run = page.getByRole('button', { name: 'Run Description', exact: true })
  const found = page
    .getByRole('region', { name: 'Description', exact: true })
    .getByRole('button', { name: /ごろごろ/ })
  await expect(failure).toContainText('Characters could not be loaded.')
  await expect(picker).toContainText('Search waits until the 1 required character loads.')
  await expect(run).toBeDisabled()
  await expect(page).toHaveURL(new RegExp(`ch=${mochi.id}`))

  await page.unroute('**/api/characters/bindings', fail)
  await failure.getByRole('button', { name: 'Retry' }).click()
  await expect(picker.getByRole('button', { name: /^Mochi/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(failure).toBeHidden()
  await run.click()
  await expect(found).toBeVisible()
  expect(searches.at(-1)).toMatchObject({ characterIds: [mochi.id] })

  // A failed refresh of characters that already loaded blocks nothing: the filter stays usable.
  let refreshes = 0
  await page.route('**/api/characters/bindings', (route) => {
    refreshes += 1
    return fail(route)
  })
  await refocus(page)
  await expect.poll(() => refreshes).toBe(2)
  const searched = page.waitForResponse('**/api/search')
  await run.click()
  await searched
  await expect(run).not.toHaveAttribute('aria-busy')
  await expect(failure).toBeHidden()
  await expect(picker.getByRole('button', { name: /^Mochi/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  expect(searches.at(-1)).toMatchObject({ characterIds: [mochi.id] })
  await page.unroute('**/api/characters/bindings')

  // The admin can also drop the filter and search without it.
  await page.route('**/api/characters/bindings', fail)
  await page.reload()
  await expect(failure).toContainText('Characters could not be loaded.')
  await picker.getByRole('button', { name: 'Search without characters' }).click()
  await expect(page).not.toHaveURL(/ch=/)
  await expect(page).toHaveURL(/q=cat/)
  await expect(failure).toBeVisible()
  await run.click()
  await expect(found).toBeVisible()
  expect(searches.at(-1)).not.toHaveProperty('characterIds')
  await page.unroute('**/api/characters/bindings', fail)
})

test.describe('in Traditional Chinese', () => {
  test.use({ locale: 'zh-TW' })
  test('the characters pages read in Traditional Chinese', async ({ page }) => {
    await page.goto('/#/characters')
    await expect(page.getByRole('heading', { level: 1, name: '角色' })).toBeVisible()
    await page.getByRole('link', { name: /^Mochi/ }).click()
    await page.getByRole('link', { name: '編輯資料' }).click()
    await expect(page.getByLabel('名稱', { exact: true })).toHaveValue('Mochi')
    await expect(page.getByRole('button', { name: '儲存變更' })).toBeDisabled()
    await page.getByRole('button', { name: '選擇頭像', exact: true }).click()
    await expect(page.getByRole('dialog', { name: '選擇頭像' })).toBeVisible()
  })
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })
  test('the characters pages and the sticker choice fit the screen', async ({ page }) => {
    const mochi = await characterNamed(page, 'Mochi')
    const profile = `#/characters?character=${mochi.id}`
    for (const hash of ['#/characters', profile, `${profile}&edit=profile`]) {
      await page.goto(`/${hash}`)
      await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible()
      await page.waitForLoadState('networkidle')
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      )
      expect(overflow, hash).toBeLessThanOrEqual(0)
    }
    await page.getByRole('button', { name: 'Choose stickers' }).click()
    const picker = page.getByRole('dialog', { name: 'Choose reference stickers' })
    expect(await picker.boundingBox()).toEqual({ x: 0, y: 0, width: 390, height: 844 })
    await expect(picker.getByRole('button', { name: 'Use 1 sticker' })).toBeInViewport()
  })
})

test('deleting a character asks first and keeps its stickers', async ({ page }) => {
  const tofu = await characterNamed(page, 'Tofu')
  const count = (await stickers(page)).length
  await page.goto(`/#/characters?character=${tofu.id}`)
  await page.getByRole('link', { name: 'Edit profile' }).click()
  const remove = page.getByRole('button', { name: 'Delete character…' })
  const dialog = page.getByRole('dialog', { name: 'Delete “Tofu”?' })
  await remove.click()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  expect(await names(page)).toContain('Tofu')

  await remove.click()
  await dialog.getByRole('button', { name: 'Delete character' }).click()
  await expect(page).toHaveURL(/#\/characters$/)
  await expect(page.getByRole('link', { name: /^Mochi/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /^Tofu/ })).toHaveCount(0)
  const bindings = await read<Binding[]>(page, '/characters/bindings')
  expect(bindings.some((row) => row.characterId === tofu.id)).toBe(false)
  expect((await stickers(page)).length).toBe(count)
})

test('each sticker set in the library shows the characters on its stickers', async ({ page }) => {
  const cat = await withLettering(page, 'ごろごろ', 'Daily replies')
  const penguin = await withLettering(page, '謝謝你', 'Daily replies')
  const bao = await createCharacter(page, 'Bao')
  const kiki = await createCharacter(page, 'Kiki')
  expect((await bindStickers(page, bao, [cat, penguin], 'include')).ok()).toBe(true)
  expect((await bindStickers(page, kiki, [penguin], 'include')).ok()).toBe(true)

  // Daily replies holds the cat in its Cats set and the penguin among its independent stickers.
  await page.goto('/#/library')
  const daily = page.getByRole('region', { name: 'Daily replies' })
  const cats = daily.getByRole('list', { name: 'Characters in Cats', exact: true })
  const independent = daily.getByRole('list', {
    name: 'Characters in Independent stickers',
    exact: true,
  })
  const chip = (list: Locator, name: string) =>
    list.getByRole('link', { name: `${name}, on 1 sticker`, exact: true })
  await expect(chip(cats, 'Bao')).toBeVisible()
  await expect(chip(cats, 'Kiki')).toHaveCount(0)
  await expect(chip(independent, 'Bao')).toBeVisible()
  await expect(chip(independent, 'Kiki')).toBeVisible()

  // The characters describe the tiles beneath them, so the filter narrows them too.
  const filter = page.getByPlaceholder('Filter by lettering, description or tag')
  await filter.fill('ごろごろ')
  await expect(independent).toHaveCount(0)
  await expect(chip(cats, 'Bao')).toBeVisible()
  await filter.fill('')

  // Excluding the penguin takes Bao off its group once the bindings refresh.
  expect((await bindStickers(page, bao, [penguin], 'exclude')).ok()).toBe(true)
  await refocusCharacters(page)
  await expect(chip(independent, 'Bao')).toHaveCount(0)
  await expect(chip(independent, 'Kiki')).toBeVisible()
  await expect(chip(cats, 'Bao')).toBeVisible()

  // A character opens its profile.
  await chip(independent, 'Kiki').click()
  await expect(page).toHaveURL(new RegExp(`character=${kiki.id}`))
  await expect(page.getByRole('heading', { name: 'Kiki', level: 1 })).toBeVisible()

  // Characters that never loaded are reported, and a retry brings them to their sets.
  const fail = failWith('Characters are unavailable.')
  await page.route('**/api/characters', fail)
  await page.goto('/#/library')
  await page.reload()
  const failure = page.getByRole('alert').filter({ hasText: 'Characters could not be loaded.' })
  await expect(failure).toContainText('The API failed.')
  await expect(cats).toHaveCount(0)
  await page.unroute('**/api/characters', fail)
  await failure.getByRole('button', { name: 'Retry' }).click()
  await expect(chip(cats, 'Bao')).toBeVisible()
  await expect(failure).toHaveCount(0)

  expect((await deleteCharacter(page, bao)).ok()).toBe(true)
  expect((await deleteCharacter(page, kiki)).ok()).toBe(true)
})

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox()
  if (box === null) throw new Error('The element is not on screen.')
  return box
}

test('a linked character in the inspector previews how it looks', async ({ page }) => {
  const cat = await withLettering(page, 'ごろごろ')
  const nori = await createCharacter(page, 'Nori', ['Nori-chan'])
  const features = 'A round yellow face with two black dot eyes and no mouth.'
  const profile = { id: nori.id, species: 'cat', visualFeatures: features }
  expect((await updateCharacter(page, profile)).ok()).toBe(true)
  expect((await bindStickers(page, nori, [cat], 'include')).ok()).toBe(true)

  await page.goto(`/#/library?sticker=${cat.id}`)
  const inspector = page.getByRole('complementary')
  const name = identityRow(inspector, 'Nori').getByRole('link', { name: 'Nori', exact: true })
  const preview = page.getByRole('tooltip')

  // Resting on the name opens the preview beside the inspector, so it covers no other row.
  await name.hover()
  await expect(preview).toContainText('Also Nori-chan')
  await expect(preview).toContainText(features)
  await expect(preview).toContainText('cat')
  await expect(preview).toContainText('1 sticker · 1 sticker set')
  await expect(name).toHaveAttribute('aria-describedby', (await preview.getAttribute('id')) ?? '')
  const card = await boxOf(preview)
  const panel = await boxOf(inspector)
  expect(card.x + card.width).toBeLessThan(panel.x)

  // The pointer can cross to the preview without closing it, and leaving both closes it.
  await preview.hover()
  await page.waitForTimeout(400)
  await expect(preview).toBeVisible()
  await page.mouse.move(panel.x + panel.width / 2, panel.y + 12)
  await expect(preview).toHaveCount(0)

  // In the drawer, keyboard focus on the name opens it, and Escape closes the preview first.
  await page.setViewportSize({ width: 1024, height: 768 })
  await expect(inspector).toBeFocused()
  await inspector.getByRole('button', { name: 'Remove Nori from this sticker' }).focus()
  await page.keyboard.press('Shift+Tab')
  await expect(name).toBeFocused()
  await expect(preview).toContainText(features)
  await page.keyboard.press('Escape')
  await expect(preview).toHaveCount(0)
  await expect(inspector).toBeVisible()
  await expect(page).toHaveURL(/sticker=/)
  await page.keyboard.press('Escape')
  await expect(inspector).toBeHidden()

  expect((await deleteCharacter(page, nori)).ok()).toBe(true)
})
