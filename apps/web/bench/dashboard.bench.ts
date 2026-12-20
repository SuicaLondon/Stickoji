import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname } from 'node:path'
import { expect, test, type Browser, type CDPSession, type Page } from '@playwright/test'
import { advanceBatch, createCatalog, pendingCount, requeueBatch, type Catalog } from './catalog'
import { emptyTraffic, mockApi, type Traffic } from './mock-api'
import {
  cdpMetrics,
  domNodes,
  heapUsed,
  installProbes,
  readProbes,
  resetProbes,
  round,
  summarize,
} from './probes'

// Runs the production dashboard build against a synthetic catalog while a batch of analysis
// jobs completes, and writes what it measured to BENCH_OUT. See bench/README.md.
const sizes = (process.env.BENCH_SIZES ?? '100,500,2000').split(',').map(Number)
const cycles = Number(process.env.BENCH_CYCLES ?? 20)
if (!Number.isSafeInteger(cycles) || cycles < 1) throw new Error('BENCH_CYCLES must be positive.')
if (sizes.some((size) => !Number.isSafeInteger(size) || size < 50))
  throw new Error('Each benchmark size must contain at least 50 stickers.')
const out = process.env.BENCH_OUT ?? 'bench/test-results/results.json'
const only = process.env.BENCH_ONLY?.split(',')
const pagesWanted = process.env.BENCH_PAGES?.split(',')

type Result = Record<string, unknown>
function record(name: string, result: Result) {
  mkdirSync(dirname(out), { recursive: true })
  let all: Record<string, Result> = {}
  if (existsSync(out)) all = JSON.parse(readFileSync(out, 'utf8'))
  all[name] = result
  writeFileSync(out, JSON.stringify(all, null, 2))
  console.log(name, JSON.stringify(result))
}

const pageHashes = (catalog: Catalog): Record<string, string> => ({
  library: '#/library',
  collection: `#/collections?collection=${catalog.collections[0].id}`,
  collections: '#/collections',
  characters: '#/characters',
  import: '#/import',
  queue: '#/queue',
  search: '#/search',
  usage: '#/usage',
  management: '#/management',
})

// Wait until no API response has arrived for `quiet` ms.
async function settle(traffic: { current: Traffic }, quiet = 250, limit = 20_000) {
  const deadline = Date.now() + limit
  let seen = -1
  let since = Date.now()
  while (Date.now() < deadline) {
    const now = traffic.current.requests
    if (now !== seen) {
      seen = now
      since = Date.now()
    } else if (Date.now() - since >= quiet) return
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error('API requests did not settle.')
}

const baseURL = `http://127.0.0.1:${process.env.BENCH_PORT ?? '5175'}`

// A stopped poller or a failed page must never look like a fast update.
async function checkProgress(page: Page, catalog: Catalog) {
  const open = catalog.jobs.filter((job) => job.state !== 'completed').length
  await expect(page.locator('nav a[href="#/queue"] > span').last()).toHaveText(String(open))
  expect(await page.pageErrors()).toEqual([])
}

function step(catalog: Catalog, count: number) {
  // Requeue before the batch drains. The dashboard stops polling when nothing is pending.
  if (pendingCount(catalog) <= count) requeueBatch(catalog)
  advanceBatch(catalog, Math.min(count, pendingCount(catalog) - 1))
}

// A fresh context per measurement, so clocks, caches and probes never carry over.
async function open(
  browser: Browser,
  size: number,
  hash: string,
  countRenders: boolean,
  nativeFrames = false,
) {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 1440, height: 900 },
    locale: 'en-US',
  })
  const page = await context.newPage()
  const catalog = createCatalog(size)
  const traffic = { current: emptyTraffic() }
  await installProbes(page, countRenders)
  await mockApi(page, catalog, traffic)
  if (nativeFrames) await page.clock.setFixedTime(catalog.clock)
  else await page.clock.install({ time: catalog.clock })
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Performance.enable')
  await page.goto('/' + hash)
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
  await settle(traffic, 800)
  await checkProgress(page, catalog)
  return { page, catalog, traffic, cdp }
}

// Each cycle finishes 5 to 20 jobs, then lets the dashboard's next sync run.
async function runCycles(
  {
    page,
    catalog,
    traffic,
    cdp,
  }: { page: Page; catalog: Catalog; traffic: { current: Traffic }; cdp: CDPSession },
  count: number,
) {
  const script: number[] = []
  const task: number[] = []
  const requests: number[] = []
  const bytes: number[] = []
  const renders: number[] = []
  const longTasks: number[] = []
  const names: Record<string, number> = {}
  for (let cycle = 0; cycle < count; cycle += 1) {
    step(catalog, 5 + ((cycle * 7) % 16))
    traffic.current = emptyTraffic()
    await resetProbes(page)
    const before = await cdpMetrics(cdp)
    await page.clock.fastForward(4000)
    await settle(traffic)
    const after = await cdpMetrics(cdp)
    const probes = await readProbes(page)
    expect(traffic.current.requests).toBeGreaterThan(0)
    await checkProgress(page, catalog)
    script.push((after.ScriptDuration - before.ScriptDuration) * 1000)
    task.push((after.TaskDuration - before.TaskDuration) * 1000)
    requests.push(traffic.current.requests)
    if (process.env.BENCH_DEBUG)
      console.log(cycle, pendingCount(catalog), JSON.stringify(traffic.current.byPath))
    bytes.push(traffic.current.bytes)
    renders.push(probes.renders)
    longTasks.push(probes.longTasks.length)
    for (const [name, value] of Object.entries(probes.byName))
      names[name] = (names[name] ?? 0) + value
  }
  const busiest = Object.entries(names)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
  return {
    cycles: script.length,
    scriptMs: summarize(script),
    taskMs: summarize(task),
    requests: summarize(requests),
    kb: summarize(bytes.map((value) => value / 1024)),
    renders: summarize(renders),
    longTasks: longTasks.reduce((sum, value) => sum + value, 0),
    busiest,
  }
}

const wanted = (name: string) => !only || only.includes(name)

for (const size of sizes) {
  test.describe(`${size} stickers`, () => {
    for (const name of [
      'library',
      'collection',
      'collections',
      'characters',
      'import',
      'queue',
      'search',
      'usage',
      'management',
    ]) {
      test(`sync cycles on ${name}`, async ({ browser }) => {
        test.skip(!wanted('cycles') || (pagesWanted !== undefined && !pagesWanted.includes(name)))
        test.setTimeout(30 * 60_000)
        const hash = pageHashes(createCatalog(size))[name]
        // Timing pass without the render counter, then a short counting pass.
        const timed = await open(browser, size, hash, false)
        const nodes = await domNodes(timed.page)
        const timing = await runCycles(timed, cycles)
        await timed.page.context().close()
        const counted = await open(browser, size, hash, true)
        const renderPass = await runCycles(counted, Math.min(cycles, 20))
        await counted.page.context().close()
        record(`${size}/cycles/${name}`, {
          domNodes: nodes,
          ...timing,
          renders: renderPass.renders,
          busiest: renderPass.busiest,
        })
      })
    }

    test('typing into the library filter', async ({ browser }) => {
      test.skip(!wanted('typing'))
      test.setTimeout(10 * 60_000)
      const session = await open(browser, size, '#/library', false)
      const { page } = session
      const field = page.getByRole('searchbox')
      const type = async () => {
        await resetProbes(page)
        await field.fill('')
        await field.pressSequentially('synthetic', { delay: 60 })
        const probes = await readProbes(page)
        return probes.events
          .filter(
            (entry) =>
              entry.name === 'keydown' ||
              entry.name === 'keypress' ||
              entry.name === 'input' ||
              entry.name === 'keyup',
          )
          .map((entry) => entry.duration)
      }
      // Compare unchanged data with active updates. Only slow Event Timing entries are reported.
      const idleLatencies: number[] = []
      for (let k = 0; k < 3; k += 1) idleLatencies.push(...(await type()))
      const busyLatencies: number[] = []
      for (let k = 0; k < 3; k += 1) {
        step(session.catalog, 12)
        await page.clock.fastForward(4000)
        busyLatencies.push(...(await type()))
        await settle(session.traffic)
        await checkProgress(page, session.catalog)
      }
      record(`${size}/typing`, {
        idleSlowEvents: summarize(idleLatencies),
        busySlowEvents: summarize(busyLatencies),
      })
      await page.context().close()
    })

    test('scrolling the library', async ({ browser }) => {
      test.skip(!wanted('scroll'))
      test.setTimeout(10 * 60_000)
      const session = await open(browser, size, '#/library', false, true)
      const { page } = session
      const scroller = page.locator('main [class*="overflow-y-auto"]').first()
      await resetProbes(page)
      const before = await cdpMetrics(session.cdp)
      const gaps = await scroller.evaluate(async (element) => {
        // Only Date is fixed for this scenario. Frame callbacks and performance.now are native.
        const gaps: number[] = []
        const step = element.clientHeight * 0.8
        let previous = await new Promise<number>((resolve) => requestAnimationFrame(resolve))
        while (element.scrollTop + element.clientHeight < element.scrollHeight - 4) {
          element.scrollTop += step
          const now = await new Promise<number>((resolve) => requestAnimationFrame(resolve))
          gaps.push(now - previous)
          previous = now
        }
        return gaps
      })
      const after = await cdpMetrics(session.cdp)
      const probes = await readProbes(page)
      record(`${size}/scroll`, {
        steps: gaps.length,
        frameMs: summarize(gaps),
        scriptMs: round((after.ScriptDuration - before.ScriptDuration) * 1000),
        longTasks: probes.longTasks.length,
        domNodesAtEnd: await domNodes(page),
      })
      await page.context().close()
    })

    test('navigating between pages during analysis', async ({ browser }) => {
      test.skip(!wanted('navigation'))
      test.setTimeout(20 * 60_000)
      const session = await open(browser, size, '#/library', false)
      const { page } = session
      const heapStart = await heapUsed(session.cdp)
      const pagesInOrder = [
        'collections',
        'characters',
        'import',
        'queue',
        'search',
        'usage',
        'management',
        'library',
      ]
      const latencies: number[] = []
      const scripts: number[] = []
      for (let round = 0; round < 3; round += 1) {
        for (const name of pagesInOrder) {
          step(session.catalog, 5)
          const before = await cdpMetrics(session.cdp)
          const started = Date.now()
          await page.evaluate((hash) => (window.location.hash = hash), `#/${name}`)
          await page.waitForFunction(
            (hash) =>
              document.querySelector('nav a[aria-current="page"]')?.getAttribute('href') === hash &&
              document.querySelector('main h1') !== null,
            `#/${name}`,
          )
          latencies.push(Date.now() - started)
          await settle(session.traffic, 300)
          const after = await cdpMetrics(session.cdp)
          scripts.push((after.ScriptDuration - before.ScriptDuration) * 1000)
          await page.clock.fastForward(4000)
        }
      }
      const heapEnd = await heapUsed(session.cdp)
      record(`${size}/navigation`, {
        latencyMs: summarize(latencies),
        scriptMs: summarize(scripts),
        heapStartMb: round(heapStart / 2 ** 20),
        heapEndMb: round(heapEnd / 2 ** 20),
      })
      await page.context().close()
    })

    test('idle dashboard', async ({ browser }) => {
      test.skip(!wanted('idle'))
      test.setTimeout(10 * 60_000)
      const session = await open(browser, size, '#/library', false)
      const { page } = session
      // Finish every open job, let the dashboard see it, then stay idle for two minutes.
      while (pendingCount(session.catalog) > 0) advanceBatch(session.catalog, 1000)
      await page.clock.fastForward(4000)
      await settle(session.traffic)
      await checkProgress(page, session.catalog)
      session.traffic.current = emptyTraffic()
      for (let k = 0; k < 30; k += 1) await page.clock.fastForward(4000)
      await settle(session.traffic)
      record(`${size}/idle`, {
        requestsIn120s: session.traffic.current.requests,
        byPath: session.traffic.current.byPath,
      })
      await page.context().close()
    })
  })
}
