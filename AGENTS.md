# Stickoji

Before [running Stickoji locally](README.md#run-locally), check which database
`DATABASE_URL` targets. `pnpm dev` starts the API and can resume paid analysis jobs.

## Where to make changes

- When the bot and dashboard share a workflow, change the [service](docs/SYSTEM_DESIGN.md#where-to-change-behavior).
  Validate HTTP input in Hono routes. Enforce permissions and keep credentials on the server.
- Keep SQL in repositories. Pair Drizzle schema changes with migrations.
- When the API contract changes, edit the route schemas and [regenerate the dashboard types](README.md#api-and-dashboard-types).
  The generator expects the default loopback API without owner sign-in.
- For dashboard workflows, follow the [product guide](apps/web/PRODUCT.md). For components
  and layout, use the [design system](apps/web/DESIGN.md). Update English and Traditional
  Chinese strings together.

## Regression cases

- When changing [collection membership](GLOSSARY.md#catalog-and-membership), test a sticker
  shared by two collections. It appears once and stays visible if only one collection excludes it.
- When changing [Telegram search](docs/SYSTEM_DESIGN.md#search-paths), verify that results stay
  within the sender's subscriptions even when AI falls back to keywords. Inline and private
  keyword searches make zero model calls.
- When changing [analysis](docs/SYSTEM_DESIGN.md#analysis-and-publication), verify that importing
  a set queues no analysis jobs. Analysis requires separate confirmation. During review, the
  current revision stays searchable until publication succeeds.

## Verify the change

Use synthetic stickers and simulated providers in automated tests. After code changes,
run `pnpm check` and `pnpm test` from the repository root.

For either suite below, set `POSTGRES_USER` and `POSTGRES_PASSWORD` in `.env` and run
`docker compose up -d --wait db`. Both suites use isolated schemas in `sticko_test`.

- For database changes, run `pnpm test:docker` against PostgreSQL with pgvector.
- For dashboard or API contract changes, install FFmpeg and Chromium
  (`pnpm -C apps/web exec playwright install chromium`), then run `pnpm test:e2e`.
  The suite compares the generated types byte for byte with output from the test API.
