# Dashboard benchmark

Measures the local dashboard build during a simulated analysis batch.
It builds the hosted dashboard with catalog edits, media and analysis enabled,
serves it on `127.0.0.1:5175` and answers every API request from a synthetic
catalog in [mock-api.ts](mock-api.ts). No API, database, Telegram or OpenAI
request is made, so it can never resume real jobs.

```sh
pnpm -C apps/web exec playwright test -c bench/playwright.config.ts
```

For a short check, run three updates on two pages.

```sh
BENCH_ONLY=cycles BENCH_SIZES=500 BENCH_CYCLES=3 BENCH_PAGES=queue,library \
  pnpm -C apps/web exec playwright test -c bench/playwright.config.ts
```

The [catalog](catalog.ts) mixes static WebP, WebM and TGS stickers in sets of 50.
Collections follow five sets and share one with the next collection, with an
exclusion and a direct inclusion each. Half the library has a completed analysis
and character bindings. There are failed, held, paused and review jobs, and a
queued batch covering 30% of the library.

| Variable       | Default                           | Meaning                                                    |
| -------------- | --------------------------------- | ---------------------------------------------------------- |
| `BENCH_SIZES`  | `100,500,2000`                    | Library sizes to run, at least 50 stickers each            |
| `BENCH_CYCLES` | `20`                              | Progress updates per page in the timing pass               |
| `BENCH_ONLY`   | all                               | `cycles`, `typing`, `scroll`, `navigation` or `idle`       |
| `BENCH_PAGES`  | all                               | Pages for the `cycles` scenario, such as `library,queue`   |
| `BENCH_OUT`    | `bench/test-results/results.json` | Where results are written, merged by scenario              |
| `BENCH_DIST`   | a fresh build                     | Serve an existing build instead, such as a baseline commit |
| `BENCH_PORT`   | `5175`                            | Port for the static server                                 |

To compare with another commit, build it from the root of a separate worktree.
Set `BENCH_DIST` to the absolute output path when running the benchmark.

```sh
VITE_CATALOG_EDITS=true VITE_DASHBOARD_MEDIA=true VITE_STICKER_ANALYSIS=true \
  pnpm -C apps/web exec vite build --mode preview --outDir /path/to/dist
```

## Scenarios

- **cycles** — Each cycle finishes 5 to 20 jobs, starts the next one and lets the
  dashboard's 4-second poll run under Playwright's clock. The batch is requeued
  before it drains, so small libraries keep working. A timing pass records
  script and task time from Chrome's performance metrics, JSON requests and
  uncompressed response bytes, and long tasks. The mock serves full lists on the
  first sync, then only changed jobs and stickers for each list's cursor.
  It also serves full lists to older builds using GET. Each update checks that the queue badge
  reflects the simulated jobs. A second pass of up to 20 cycles counts React renders
  with a stand-in for the DevTools hook, which is too slow to leave on while
  timing.
- **typing** — Types into the library filter three times with unchanged data and
  three times during updates. Only slow Event Timing entries of at least 16 ms
  are sampled. These percentiles describe slow events only.
- **scroll** — Scrolls the library to the end in steps of 80% of a screen and
  records the time to the next frame after each step.
- **navigation** — Visits each top-level page three times during analysis. Records
  the time until the destination is selected and its heading appears, script
  time and the heap before and after.
- **idle** — Finishes the batch, then advances two minutes and counts requests.

Compare runs on the same machine under the same load. These measurements cover
the browser. Timings exclude real network and database latency. JSON sizes
exclude artwork and headers.
