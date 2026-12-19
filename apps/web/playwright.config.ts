import { defineConfig, devices } from '@playwright/test'

// Browser tests run against a disposable API (port 4311, a fresh schema in sticko_test and a
// deterministic simulated provider) and Vite in e2e mode (port 5174). Specs share that one
// database and run in file order, so there is a single worker.
export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.e2e.ts',
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://127.0.0.1:5174',
    locale: 'en-US',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'exec node --env-file-if-exists=.env --import tsx apps/api/src/e2e-server.ts',
      gracefulShutdown: { signal: 'SIGTERM', timeout: 10000 },
      cwd: '../..',
      url: 'http://127.0.0.1:4311/health',
      reuseExistingServer: false,
      stdout: 'pipe',
    },
    {
      command: 'pnpm exec vite --mode e2e',
      url: 'http://127.0.0.1:5174',
      reuseExistingServer: false,
    },
  ],
})
