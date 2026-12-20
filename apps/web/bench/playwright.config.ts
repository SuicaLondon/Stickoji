import { defineConfig, devices } from '@playwright/test'

// The benchmark serves a production build of the hosted dashboard (catalog edits, media and
// analysis enabled) on port 5175 (BENCH_PORT). Every API response comes from bench/mock-api.ts, so no API,
// database or provider runs. BENCH_DIST serves another build, such as a baseline commit's.
const port = process.env.BENCH_PORT ?? '5175'
if (!/^\d+$/.test(port)) throw new Error('BENCH_PORT must be numeric.')
const dist = process.env.BENCH_DIST ?? 'node_modules/.bench-dist'
let build = ''
if (process.env.BENCH_DIST === undefined)
  build = 'pnpm exec vite build --mode preview --outDir node_modules/.bench-dist --emptyOutDir && '

export default defineConfig({
  testDir: '.',
  testMatch: '*.bench.ts',
  // Playwright clears this directory on startup. Keep concurrent runs and E2E traces separate.
  outputDir: `test-results/${port}`,
  workers: 1,
  timeout: 10 * 60_000,
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: `http://127.0.0.1:${port}`,
    locale: 'en-US',
  },
  webServer: {
    // A plain static server, so several benchmarks can run side by side.
    command: `${build}python3 -m http.server ${port} --bind 127.0.0.1 --directory "$BENCH_DIST"`,
    cwd: '..',
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      BENCH_DIST: dist,
      VITE_CATALOG_EDITS: 'true',
      VITE_DASHBOARD_MEDIA: 'true',
      VITE_STICKER_ANALYSIS: 'true',
    },
  },
})
