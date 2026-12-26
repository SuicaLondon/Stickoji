# Stickoji

Stickoji is a Telegram bot that searches the sticker collections you follow.
Describe the reaction you want, even if you can't remember the sticker pack
or which emoji the artist picked.

## Find a sticker

Send `/collections` to the bot in private chat and subscribe to a collection.
If you have a shared link, open it and tap **Start**. Opening it twice won't
subscribe you twice. Use `/subscriptions` to see what you follow or unsubscribe.

In any chat, type the bot's username followed by a space. Replace `@YourBot` with
that username and `<collection>` with the name of a collection you follow.

| Type                           | What you'll see                                            |
| ------------------------------ | ---------------------------------------------------------- |
| `@YourBot sleepy`              | Matches across your subscriptions                          |
| `@YourBot <collection> sleepy` | Matches in that collection only                            |
| `@YourBot <collection>`        | The whole collection, including stickers awaiting analysis |

Pause to see the results. Tap a sticker to send it. **Only the sticker you choose
appears in the chat.**

In private chat, send a keyword or describe a reaction with `/ask`. Try
`/ask too tired to keep working`, then reply to a result with `something funnier`
to narrow the search. Use `/new` to clear the clues.

Stickoji searches captions, descriptions, tags and character names. It also checks
saved keywords in English, Japanese, Traditional Chinese and Simplified Chinese.
That lets `sleepy` match a sticker with a Japanese caption. Some stickers have
keywords in fewer languages.

## What happens to your search

Telegram sends your query and user ID to the bot, even when you search in a group.
[Keyword searches](apps/api/src/repositories/telegram-search-store.ts) run in
PostgreSQL without calling OpenAI. Stickoji stores your subscriptions and never needs
access to your personal sticker library.

When you use `/ask`, tap **Ask OpenAI** or refine an AI result, Stickoji can send
OpenAI your query and earlier clues. It can also share collection notes, character
details and the captions, descriptions and tags of possible matches. Keyword search
still works if AI is unavailable or you've used your daily allowance.

Search prompts and follow-up clues expire after 10 minutes. Use `/new` to clear
them sooner. A local bot keeps them in memory. The hosted bot encrypts them and
pending import choices in PostgreSQL so the next request can continue a conversation.
Expired entries stop working immediately. A daily task removes them from storage.

To count AI requests, Stickoji records your Telegram user ID, update ID and request
time. The hosted bot also tracks delivery IDs, timestamps and pseudonymous sender
identifiers to handle retries. These records contain no search text. The AI allowance
resets at midnight UTC. Daily cleanup removes records older than 24 hours. If a
cleanup fails, they remain until the next successful run.

## Manage a collection

In the dashboard, open **Import**, paste a link like `https://t.me/addstickers/NAME`
and preview the set before confirming. In **Collections**, create or open a collection
and choose **Add stickers**. You can mix whole sets and individual stickers. A sticker
in two collections appears once in search. Changes to the original Telegram set
don't sync automatically.

In **Characters**, create a profile and link it to the collection. If the same
character has several distinct looks, add them as variants on that profile.
In **Library**, you can correct character matches and add tags. Both edits
survive reanalysis.

Importing a set doesn't start analysis. Choose **Start analysis** on a sticker,
set or collection to see how many stickers are ready and what they may cost.
This skips stickers with an analysis or an open job. Once you confirm, Stickoji sends
the selected artwork and relevant notes to OpenAI. Follow progress in **Analysis queue**.

When you reanalyze a sticker, the current version stays searchable while you
compare the two. Keep it, accept the new version or merge individual fields.

In **Search playground**, local users and production owners can compare Lettering,
Description, Vector and Agent on the same query. Pressing Enter on the hosted
dashboard runs a free Description search. Vector, Agent and Compare can incur charges. Check the shared monthly
budget in **Usage & settings**. Verify uncertain charges with the provider
before retrying.

## Run locally

Install Git, Node.js 22, pnpm 10 and FFmpeg. Create a Neon PostgreSQL database
with pgvector, then clone Stickoji and install its dependencies.

```sh
git clone https://github.com/SuicaLondon/Stickoji.git
cd Stickoji
pnpm install --frozen-lockfile
pnpm --filter @stickoji/api exec playwright install chromium
test -f .env || cp .env.example .env
```

Fill in `.env` using the [configuration example](.env.example).

| Setting                 | Value                                                                 |
| ----------------------- | --------------------------------------------------------------------- |
| `DATABASE_URL`          | Pooled Neon connection for the API and bot                            |
| `DATABASE_URL_UNPOOLED` | Direct connection to the same endpoint and database for migrations    |
| `TELEGRAM_BOT_TOKEN`    | Bot token for imports, artwork and Telegram search                    |
| `OPENAI_API_KEY`        | Optional. Enables AI search and analysis until you add a managed key. |

New imports store Telegram file IDs and metadata. The dashboard fetches artwork
from Telegram as you browse. Starting the API also resumes queued jobs, which can
incur charges on an existing database.

```sh
pnpm db:migrate
pnpm db:check
pnpm dev
```

Run `pnpm web` in a second terminal and open the [dashboard](http://127.0.0.1:5173/).

In a third terminal, run `pnpm telegram:bot --enable-inline` the first time and
`pnpm telegram:bot` on later starts. Run one bot process per token. If the
dashboard works but Telegram is silent, check that this process is still running.

### Run the bot on Vercel

Production supports Telegram webhooks and sticker set imports by owners and admins.
PR previews are read-only. They cannot receive updates, import sets or run cleanup.
Production can analyze Telegram's static WebP, WebM and TGS stickers individually or in batches.
A set includes all its eligible stickers. A collection respects its exclusions and
counts shared stickers once. After confirmation, the worker sends OpenAI one image
for a still sticker or four frames in playback order for an animation.
The first result becomes searchable after embedding. A replacement waits for your review.
If delivery fails, check **Analysis queue** and retry only the affected jobs.
Update local workers before
sharing a database with production so they recognize which jobs belong to Vercel.

1. Run `pnpm db:migrate` and `pnpm db:check` against the intended database.
   The [job migration](apps/api/migrations/0017_hosted_jobs.sql) keeps existing
   jobs assigned to the local worker.
2. Set the production origin, pooled database URL, Telegram client ID, login
   secret and owner IDs. Configure `TELEGRAM_BOT_TOKEN` and a random `CRON_SECRET`
   as sensitive, production-only variables. For AI features, configure an initial
   `OPENAI_API_KEY` or [managed keys](#manage-openai-keys). Keep both OpenAI
   settings sensitive and restricted to Production. Keyword search works without them.
3. Deploy the [production build](.github/workflows/production.yml). Keep the local
   poller running until the deployment is ready. Stop it before enabling delivery.
   Replace the example domain below with the exact HTTPS production origin.

```sh
pnpm telegram:webhook enable https://example.com
pnpm telegram:webhook status https://example.com
```

The enable command checks the deployed endpoint and database first. Test `/start`
and an inline keyword from a subscribed account. To return to polling, run
`pnpm telegram:webhook disable https://example.com`, then start `pnpm telegram:bot`.
Both switches preserve pending updates. Deployment alone never registers a webhook.

The GitHub workflows [build a small FFmpeg executable](.github/scripts/build-webm.sh)
for the queue function on Linux. They [check synthetic WebM and TGS animations](.github/scripts/verify-media.mjs)
in the built function before deployment. Local development uses FFmpeg on your PATH.
The build log records the decoder configuration and license. Before sharing a built
function or its binaries, review [FFmpeg's licensing guidance](https://ffmpeg.org/legal.html)
and retain the exact source and build instructions.

### Owner access

The local dashboard opens without sign-in by default. Keep it on loopback.
Set `TELEGRAM_OWNER_IDS` to a comma-separated list of numeric Telegram user IDs.
For owner sign-in, register `http://127.0.0.1:5173/api/auth/callback` for the bot
and set `TELEGRAM_LOGIN_SECRET`. Restart the API and bot after changing owners.

In production, only owners can open **Management** and **Usage**. This keeps
invitations, audit history, key details, spending and settings private.
Local sign-in and read-only PR previews remain owner-only.

### Manage OpenAI keys

To enable **Management → API keys**, set `OPENAI_KEY_ENCRYPTION_KEY` on each server
that uses the same database, including the bot and worker. For a new installation,
generate 32 random bytes encoded as Base64 with `openssl rand -base64 32`. Keep a
backup separate from the database. For an existing installation, reuse the original
value. Restart local processes or redeploy Production after changing the setting.

Adding the first key permanently retires `OPENAI_API_KEY` for this database.
Add an enabled key and test it before removing the old setting. Deleting or
disabling the last key pauses AI work. If the master key is missing or incorrect,
key management is read-only. Restore it before retrying work.

Owners can prioritize keys, test them and see spending in **Usage**. All keys share
the same monthly budget. Check uncertain charges against the provider's bill before
reconciling them. Retry affected production jobs from **Analysis queue**.

### Invite an admin

Before upgrading, review existing admins and pending invitations. Active admins
and anyone who claims an unexpired invitation will be able to edit the catalog
and confirm paid analysis. Revoke any access you don't want to carry forward.

1. As an owner, open **Management → Admins → Invite admin**. Copy the link before
   closing the dialog and send it privately. The first eligible Telegram account
   to claim the link gets access. The link works once and expires after 24 hours.
2. The recipient opens the link, taps **Start**, then **Open dashboard** and
   signs in with the same Telegram account.
3. Admins can manage the whole catalog, including collections, sticker sets,
   characters and tags. They can confirm paid analysis against the shared budget
   and review replacement results. The dashboard shows them the estimated cost
   before they confirm. Telegram shows only how many stickers are eligible.

Cancel an unused invitation or remove an admin from the same page. Removal blocks
further dashboard requests and bot management actions. It preserves collection subscriptions.

### Manage stickers in private chat

Owners and admins can send `/import` in private chat. Choose a collection
if prompted, then send one sticker from each set you want to add. Each sticker
imports its entire set into the same collection. Tap **Change collection** to
switch, or **Done** to finish. Sending `/cancel` or leaving the import idle for
10 minutes also stops it. Sets already added stay in the collection.

- Send `/manage` to browse all collections, sets and stickers. Create a collection
  with `/newcollection NAME`. Each account has its own menu, valid for ten minutes.
- Unlinking a set keeps it in the library. Deleting a collection requires two
  confirmations and removes subscriptions and membership links. It keeps the
  underlying stickers, sets, characters and analysis history.
- Choose **Analyze set** after import or select a sticker or set in the menu.
  Check the eligible count before confirming paid work. To see the estimated
  cost or analyze a whole collection, use the dashboard.
- Open **Pending reviews** to compare the current version with a proposal.
  Accept or keep one version at a time, or apply a decision to the remaining
  proposals in that selection. A newer proposal needs a fresh review.

### API and dashboard types

The API generates [OpenAPI](http://127.0.0.1:4310/openapi.json) from its routes.
Explore it in [Swagger UI](http://127.0.0.1:4310/docs) or, after signing in,
[through the dashboard](http://127.0.0.1:5173/api/docs).

After changing the API contract, run `pnpm --filter @stickoji/web gen:api` against
the default local API. The browser tests compare the [dashboard types](apps/web/src/types/openapi.ts)
with a fresh copy generated from the test API.

See the [glossary](GLOSSARY.md) for project terms and the [system design](docs/SYSTEM_DESIGN.md)
for how the bot and dashboard share the catalog.
