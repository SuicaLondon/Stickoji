import type { CDPSession, Page } from '@playwright/test'

declare global {
  interface Window {
    __bench: {
      renders: number
      inMain: number
      byName: Record<string, number>
      commits: number
      longTasks: number[]
      events: { name: string; duration: number }[]
      countRenders: boolean
    }
  }
}

// Runs before the dashboard loads. A stand-in for the React DevTools hook counts the function
// and memo components that rendered in each commit (React marks them with PerformedWork) and
// names the busiest ones. Walking the tree costs time, so timing runs leave it off.
export function installProbes(page: Page, countRenders: boolean) {
  return page.addInitScript((countRenders: boolean) => {
    const bench: Window['__bench'] = {
      renders: 0,
      inMain: 0,
      byName: {},
      commits: 0,
      longTasks: [],
      events: [],
      countRenders,
    }
    window.__bench = bench
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) bench.longTasks.push(entry.duration)
    }).observe({ type: 'longtask', buffered: true })
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries())
        bench.events.push({ name: entry.name, duration: entry.duration })
    }).observe({ type: 'event', durationThreshold: 16, buffered: true } as PerformanceObserverInit)
    if (!countRenders) return

    type Fiber = {
      tag: number
      flags: number
      child: Fiber | null
      sibling: Fiber | null
      type: string | { displayName?: string; name?: string; type?: { name?: string } } | null
    }
    const componentTags = new Set([0, 1, 11, 14, 15])
    const nameOf = ({ type }: Fiber) => {
      if (typeof type === 'string') return type
      return type?.displayName ?? type?.name ?? type?.type?.name ?? 'Anonymous'
    }
    // React can reuse the previous tree beneath a skipped component. Those fibers
    // still carry their last render's flags and must not be counted a second time.
    let previous = new WeakSet<Fiber>()
    const walk = (root: Fiber | null, current: WeakSet<Fiber>, inside: boolean) => {
      for (let fiber = root; fiber; fiber = fiber.sibling) {
        current.add(fiber)
        const within = inside || fiber.type === 'main'
        if (!previous.has(fiber) && componentTags.has(fiber.tag) && (fiber.flags & 1) === 1) {
          bench.renders += 1
          if (within) bench.inMain += 1
          const name = nameOf(fiber)
          bench.byName[name] = (bench.byName[name] ?? 0) + 1
        }
        walk(fiber.child, current, within)
      }
    }
    Object.defineProperty(window, '__REACT_DEVTOOLS_GLOBAL_HOOK__', {
      value: {
        supportsFiber: true,
        renderers: new Map(),
        inject: () => 1,
        onScheduleFiberRoot: () => {},
        onCommitFiberRoot: (_id: number, root: { current: Fiber }) => {
          bench.commits += 1
          const current = new WeakSet<Fiber>()
          walk(root.current, current, false)
          previous = current
        },
        onCommitFiberUnmount: () => {},
        onPostCommitFiberRoot: () => {},
        checkDCE: () => {},
      },
    })
  }, countRenders)
}

export async function resetProbes(page: Page) {
  await page.evaluate(() => {
    const bench = window.__bench
    bench.renders = 0
    bench.inMain = 0
    bench.byName = {}
    bench.commits = 0
    bench.longTasks = []
    bench.events = []
  })
}

export const readProbes = (page: Page) => page.evaluate(() => structuredClone(window.__bench))

export type Metrics = Record<string, number>

export async function cdpMetrics(cdp: CDPSession): Promise<Metrics> {
  const { metrics } = (await cdp.send('Performance.getMetrics')) as {
    metrics: { name: string; value: number }[]
  }
  return Object.fromEntries(metrics.map(({ name, value }) => [name, value]))
}

export async function heapUsed(cdp: CDPSession) {
  await cdp.send('HeapProfiler.collectGarbage')
  const { usedSize } = (await cdp.send('Runtime.getHeapUsage')) as { usedSize: number }
  return usedSize
}

export const domNodes = (page: Page) =>
  page.evaluate(() => document.getElementsByTagName('*').length)

export function summarize(values: number[]) {
  if (values.length === 0) return { n: 0, median: 0, p95: 0, mean: 0, max: 0 }
  const sorted = [...values].sort((a, b) => a - b)
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length
  return {
    n: values.length,
    median: round(at(0.5)),
    p95: round(at(0.95)),
    mean: round(mean),
    max: round(sorted[sorted.length - 1]),
  }
}

export const round = (value: number) => Math.round(value * 100) / 100
