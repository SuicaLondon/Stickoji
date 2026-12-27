# Stickoji system design

Start with the [README](../README.md) for setup and the [glossary](../GLOSSARY.md)
for terminology. The dashboard and bot share a PostgreSQL catalog. Each process can
reach the database independently, so a working dashboard does not establish that the
bot is receiving Telegram updates.

## Processes and boundaries

| Entry point                                         | What it runs                                                                                                                                  |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| [Dashboard](../apps/web/src)                        | React and Vite on loopback port 5173. The browser sends requests to the same origin through the [Vite proxy](../apps/web/vite.config.ts).     |
| [Local API](../apps/api/src/server.ts)              | Hono on loopback port 4310 and one analysis worker in the same process.                                                                       |
| [Telegram bot](../apps/api/src/telegram-bot.ts)     | One long poller per bot token. It handles inline queries, private search, subscriptions and admin imports independently of the HTTP listener. |
| [Vercel handler](../apps/api/src/vercel.ts) | The dashboard, production Telegram webhook and daily cleanup task. |
| [Vercel queue consumer](../apps/api/src/vercel-analysis.ts) | Runs a confirmed WebP, WebM or TGS sticker job in production. It never scans for other jobs. |

The API and bot check the [database](../apps/api/src/platform/db.ts) on startup.
Development uses a pooled Neon connection. Explicit migrations use a direct connection
to the same endpoint and database. Docker PostgreSQL hosts the isolated integration tests
and walkthrough. Starting the local API can resume queued work and incur charges.

The [hosted guard](../apps/api/src/http/routes/hosted-guard.ts) checks the deployment
environment and account role after authentication. Both environments support catalog reads and
Lettering and Description search. PR previews keep the catalog read-only and have no
bot credentials. Production can fetch imported artwork and allows a fixed set of
catalog edits. Owners and admins can create collections, change membership and context, manage
characters and variants, review identities and edit manual tags. They can preview a
Telegram set and confirm the import within 30 minutes. Preview samples belong to
the initiating account. The bot reads published changes from the shared database.
Both roles can confirm analysis of static WebP, WebM and TGS stickers from Telegram by
sticker, set or collection, review replacements and retry failed or paused jobs.
Both roles can correct or merge analysis fields. In production, only owners can
run vector and agent searches from the dashboard, draft character profiles with AI,
manage API keys, change the shared budget or reconcile a charge.

### Telegram delivery

The [local poller](../apps/api/src/telegram-bot.ts) and [production webhook](../apps/api/src/vercel-telegram.ts)
share [the same handlers](../apps/api/src/telegram-runtime.ts). Only one receiver
can run for a token. Registration is an explicit [operator action](../README.md#run-the-bot-on-vercel).
Each delivery must carry the Telegram secret header and reach the configured origin.
Dashboard cookies grant no access to this endpoint.

The [delivery store](../apps/api/src/repositories/telegram-updates.ts) records update IDs
before dispatch. Telegram retries a busy private sender while other senders and inline
queries proceed. Inline handlers check for newer input before replying. The handler
awaits outgoing replies. Once processing starts, a failed delivery may need a new
user request because replaying it could repeat a message, import or charge.

The hosted bot uses [encrypted continuations](../apps/api/src/repositories/telegram-bot-state.ts)
for private follow-ups, inline handoffs, import choices and administration menus. The database stores
opaque lookup keys. Each entry expires after ten minutes. A rotated bot token
invalidates outstanding entries and requires webhook registration again.

The [private management menu](../apps/api/src/services/telegram-admin.ts) binds each
action to a sender, message, single-use menu and current access grant. Import receipts
can open an analysis preview. Only a separate confirmation can enqueue work. The bot
checks the original grant inside each write transaction. Collection deletion checks
the displayed impact again under lock. Review actions carry the original proposal IDs,
so a later proposal cannot inherit an earlier decision.

Both bot entry points use the dashboard's batch and review services. A successful
transaction wakes the local consumer or sends committed job IDs to Vercel Queues.
The local poller starts its consumer on the first confirmed job and can then resume
other approved local work. An idle bot does not poll PostgreSQL for new jobs.

### Where to change behavior

- [HTTP routes](../apps/api/src/http/routes) validate requests and define the OpenAPI
  contract. [Documentation routes](../apps/api/src/http/routes/documentation.ts) serve
  Swagger UI and the schema. Follow the [type generation steps](../README.md#api-and-dashboard-types)
  after a contract change.
- [Services](../apps/api/src/services) implement the workflows. The [API bootstrap](../apps/api/src/bootstrap.ts)
  and [bot runtime](../apps/api/src/telegram-runtime.ts) supply their dependencies.
- [Repositories](../apps/api/src/repositories) own queries and transactions against the
  [Drizzle schema](../apps/api/src/platform/schema.ts). Apply database changes through
  [migrations](../apps/api/migrations). [Platform adapters](../apps/api/src/platform)
  handle external services, database connections and media storage.

## Access and audit history

The local dashboard opens without sign-in by default. In this mode, admin invitations,
managed keys and audit history are unavailable. With [sign-in](../README.md#owner-access)
enabled, local and preview deployments accept configured owner IDs. Production also
accepts current admin grants. The [access routes](../apps/api/src/http/routes/access-routes.ts)
protect the catalog, media, job stream, health check and API documentation.

[Invitations](../apps/api/src/services/admin-invitations.ts) grant private bot management
and production catalog access. The database stores a digest of the single-use token. The
[access repository](../apps/api/src/repositories/access-store.ts) creates a fresh grant
and consumes the invitation in one transaction. Every admin request checks the
grant that issued the session. Revocation deletes the sessions. A new grant
cannot revive an old session. Both dashboard and bot imports lock and recheck
the original grant before saving. Dashboard tabs signal sign-out and session
checks without sharing account details. Each tab hides the dashboard and open
dialogs during a cross-tab check. The same account can resume its work. While
checks fail, the tab keeps its data and unsaved edits hidden behind Retry. An
account or role change clears the previous session's private data. Dashboard writes
name the account they are for. The API refuses them once the browser's session
belongs to another account.
Only owners can manage invitations and grants, inspect keys, read audit history
and see usage or budget settings. The dashboard still shows admins an estimate before
they confirm analysis. Telegram shows only the eligible count.

The [audit actor](../apps/api/src/platform/audit-actor.ts) identifies the signed-in account,
Telegram sender or anonymous local source. The [audit repository](../apps/api/src/repositories/audit-store.ts)
records successful changes in the same transaction as the write. Retained actor and
target IDs let owners trace deleted records. The [audit API](../apps/api/src/http/routes/audit-routes.ts)
requires an owner session.

## Import and artwork

1. [Telegram intake](../apps/api/src/services/telegram-imports.ts) previews up to three
   samples from a regular set. A dashboard confirmation imports the set. An admin using
   [private import](../apps/api/src/services/telegram-bot-import.ts) can send one sticker
   per set after choosing a collection. Each `/import` loads all collections regardless
   of subscriptions. Each sticker renews the ten-minute timeout and rechecks the grant
   and destination. Removing the destination requires a new choice. **Done** and
   `/cancel` stop future imports without undoing previous ones.
2. The service validates files in memory. The [import repository](../apps/api/src/repositories/import-store.ts)
   saves file IDs, format, motion and a content digest. Identical artwork can belong to
   several sets. Reimporting reuses the saved snapshot. Neither path starts analysis.
3. For artwork, the API [looks up the Telegram file ID](../apps/api/src/repositories/media-store.ts)
   by digest. [Concurrent reads](../apps/api/src/services/telegram-assets.ts) share
   the same in-flight download. The [asset reader](../apps/api/src/catalog/sticker-assets.ts)
   verifies the digest before serving or decoding bytes. Inline delivery returns the file
   ID directly to Telegram.
4. Successful anonymous local media responses allow private browser caching for one day.
   Protected responses use `no-store`. Legacy files without a Telegram mapping still
   require a disk backup. A database backup alone cannot restore lost artwork.

## Membership and identity

[Scope queries](../apps/api/src/repositories/scope-store.ts) combine followed set members
and direct inclusions, apply exclusions within each collection and deduplicate the union.
Telegram queries intersect that scope with the sender's subscriptions and require a
deliverable file ID. Private search checks eligibility again before sending each sticker.

Collection links suggest character profiles for future analysis. Sticker bindings record
who appears. [Character matching](../apps/api/src/search/characters.ts) resolves names,
aliases and variants. A costume narrows the appearance while preserving the wearer's
identity. Explicit bindings and manual tags survive reanalysis.

## Analysis and publication

1. [Batch selection](../apps/api/src/repositories/analysis-batch-store.ts) previews the
   eligible count and estimate. Confirmation rechecks membership, open jobs and base
   revisions. PostgreSQL holds the jobs.
2. The [local worker](../apps/api/src/services/job-worker.ts) drains ready work at startup and
   after relevant changes. When idle, it waits for a wake-up or the next deadline. A
   [server-sent event](../apps/api/src/http/routes/job-events.ts) prompts the dashboard
   to sync jobs on connection and after changes. The [queue hook](../apps/web/src/hooks/queue/use-jobs.ts)
   also refreshes every two seconds while jobs are pending. The production dashboard
   checks pending jobs every four seconds in a visible tab and stops after
   five minutes without progress.
3. A job uses one still or four ordered frames. [Analysis context](../apps/api/src/services/context.ts)
   adds set and collection notes and candidate profiles to the [versioned prompts](../apps/api/src/prompts).
   Profile photos are for display only. Only the local worker can generate a pending
   set note with up to three samples. In production, [FFmpeg](../apps/api/src/catalog/ffmpeg.ts)
   decodes WebM in a temporary directory and cleans up even on failure. The bundled
   Linux decoder runs with a 512 MiB address-space limit, a 32 MiB limit per allocation,
   a four-stream limit and a 15-second deadline. A separate
   [worker thread](../apps/api/src/catalog/tgs-worker.ts) renders self-contained TGS
   animations in memory. The worker has a 15-second deadline and an empty environment.
   Decoding failures and fully transparent TGS samples release the reservation before any model request.
4. A first analysis publishes after embedding. Reanalysis creates a [proposal](../apps/api/src/services/reviews.ts).
   The current revision stays searchable while an admin compares, keeps, accepts or
   merges fields. [Keyword-only changes](../apps/api/src/catalog/analysis-review.ts) can
   reuse the existing embedding.

The [dashboard cache](../apps/web/src/api/sync.ts) keeps separate cursors for
`POST /jobs/sync` and `POST /stickers/sync`. Each starts with an empty request
object and a full list. Later reads send the last successful cursor and merge
changed rows by ID. A deletion resets the affected list. Hosted responses also
include stalled jobs so their buttons can appear or disappear as leases expire.

**Retry all** sends the confirmed job IDs in one `POST /jobs/retry-batch` request,
across all pages and filters. The [repository](../apps/api/src/repositories/job-store.ts)
locks the selected rows and requeues only eligible failed or paused jobs, preserving
their stage and any saved draft. Once the server receives the request, the tab can
close. The [service](../apps/api/src/services/jobs.ts) reports accepted, unconfirmed
and skipped counts after delivery. Stalled deliveries still have individual controls.

`POST /jobs/retry` changes one job and names the action its button showed. `retry` requeues
a failed or paused job, `resume` sends a stalled delivery again and `check` holds a lost
attempt for reconciliation. The repository compares the action with the job's current state
under the row lock and refuses one that no longer fits. A late check never queues paid work.

The [sync query](../apps/api/src/repositories/dashboard-sync.ts) reads the rows
and the oldest open transaction ID in the same PostgreSQL snapshot. The next
read includes that ID. A slow transaction can cause repeated rows, which the
client merges without duplicates. Apply the [sync migration](../apps/api/migrations/0018_dashboard_sync.sql)
before running this API. Existing stickers and analyses need no backfill.

The production dashboard [sends](../apps/api/src/platform/analysis-queue.ts) each
committed job ID to Vercel Queues with its own delivery key. It sends up to four
messages at a time and finishes the batch even if one send fails. The queue
processes one sticker at a time.
The [consumer](../apps/api/src/services/hosted-analysis.ts) claims that ID in
PostgreSQL and reserves each stage separately. The `hosted` flag keeps local
workers from claiming cloud jobs. Redelivery can resume embedding
from a saved draft. An uncertain charge or expired lease puts the attempt on
hold for reconciliation. An expired lease is held even if an import has moved the
sticker's Telegram file. Claims, deliveries and retries still require the file.
A failed send leaves unclaimed work available for manual retry. The queue may have
accepted that message anyway, so a late failure never stops a job that has changed
since it was queued. Owners and admins can resume a queued job after three minutes
without a new worker claim. The queue carries no images, prompts or credentials.

## Search paths

- **Telegram keywords.** [Inline search](../apps/api/src/services/telegram-inline-search.ts)
  waits 450 ms on the first page of a nonempty query. The [parser](../apps/api/src/catalog/telegram-query.ts)
  selects the longest matching collection prefix. A collection alone browses its members,
  including stickers without an analysis. [Keyword lookup](../apps/api/src/repositories/telegram-search-store.ts)
  checks character, variant and subject constraints. Direct matches rank ahead of
  [synonyms](../apps/api/src/search/keyword-synonyms.ts), which must match a whole
  multilingual keyword or manual tag. No model runs during this lookup.
- **Dashboard.** [Search services](../apps/api/src/services/discovery.ts) apply the
  selected collections to Lettering, Description, Vector and Agent. [Vector retrieval](../apps/api/src/repositories/search-store.ts)
  compares 256-dimensional text embeddings with pgvector cosine similarity. The
  [vector panel](../apps/api/src/services/search.ts) filters weak matches.
- **Private AI search.** [Private search](../apps/api/src/services/telegram-private-search.ts)
  uses the shared agent to choose tools, refine a request and select retrieved candidates.
  The bot offers keyword fallback when AI is unavailable. [Search memory](../apps/api/src/services/telegram-search-memory.ts)
  holds up to 32 entries per sender for ten minutes each. `/new` clears them. The
  separate `private_search_turns` table records Telegram user IDs, update IDs and timestamps
  for deduplication and the daily allowance. The allowance counts only requests since
  midnight UTC. Duplicate detection also covers recent requests from the previous day.

The [local cleanup task](../apps/api/src/services/search-turn-cleanup.ts) runs on startup
and at midnight UTC. In production, [Vercel Cron](../vercel.json) calls the separate
cleanup endpoint with a bearer secret once a day. It deletes expired continuations
and removes delivery and AI turn records older than 24 hours. Subscriptions and
billing records are unaffected.

## Paid operations

The [usage ledger](../apps/api/src/repositories/usage-store.ts) reserves estimated costs
against one monthly budget across keys. Database locks are released before provider calls.
The [dispatcher](../apps/api/src/services/openai-dispatch.ts) attributes each attempt to
a key and shares the reservation across eligible retries. After the first managed key,
deleting all managed keys leaves the environment fallback disabled. The API and bot need
the same server-side master key to open the [key vault](../apps/api/src/platform/key-vault.ts).
The hosted worker also reads that key. A missing or invalid master key leaves stored
credentials unavailable and disables changes to them. The first write locks the key
table and checks an existing credential before adding one. See [key setup](../README.md#manage-openai-keys).

An uncertain charge retains its reservation. Check the provider's bill before reconciling
it in **Usage & settings**. A linked failed job requires a separate retry. A search or
draft charge may have no job.
