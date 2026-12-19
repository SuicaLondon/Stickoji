# Sticko

Sticko is a Telegram bot that searches the sticker collections you follow.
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

Sticko searches captions, descriptions, tags and character names. It also checks
saved keywords in English, Japanese, Traditional Chinese and Simplified Chinese.
That lets `sleepy` match a sticker with a Japanese caption. Some stickers have
keywords in fewer languages.

## What happens to your search

Telegram sends your query and user ID to the bot, even when you search in a group.
[Keyword searches](apps/api/src/repositories/telegram-search-store.ts) run in
PostgreSQL without calling OpenAI. Sticko stores your subscriptions and never needs
access to your personal sticker library.

When you use `/ask`, tap **Ask OpenAI** or refine an AI result, Sticko can send
OpenAI your query and earlier clues. It can also share collection notes, character
details and the captions, descriptions and tags of possible matches. Keyword search
still works if AI is unavailable or you've used your daily allowance.

The bot keeps [search prompts and follow-up clues](apps/api/src/services/telegram-search-memory.ts)
in memory for up to 10 minutes per entry. To count AI requests, Sticko records
your Telegram user ID, update ID and the time of each request. These records
contain no search text.

Your AI allowance resets at midnight UTC. The bot deletes request records older
than 24 hours at startup and every midnight UTC. With the bot running normally,
records stay in the database for 24 to 48 hours. If the bot is offline, it
catches up when it starts again.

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
set or collection and check the estimate. Once you confirm, Sticko sends the
artwork and relevant notes to OpenAI. Follow progress in **Analysis queue**.

When you reanalyze a sticker, the current version stays searchable while you
compare the two. Keep it, accept the new version or merge individual fields.

Use **Search playground** to compare Lettering, Description, Vector and Agent
on the same query. Vector and Agent can incur charges. Check the shared monthly
budget in **Usage & settings**. Verify uncertain charges with the provider
before retrying.

## Run locally

Install Node.js 22, pnpm 10 and FFmpeg. Create a Neon PostgreSQL database with
pgvector, then run these commands from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm --filter @sticko/api exec playwright install chromium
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

### Owner access

The local dashboard opens without sign-in by default. Keep it on loopback.
Set `TELEGRAM_OWNER_IDS` to a comma-separated list of numeric Telegram user IDs.
For owner sign-in, register `http://127.0.0.1:5173/api/auth/callback` for the bot
and set `TELEGRAM_LOGIN_SECRET`. Restart the API and bot after changing owners.

In **Management**, signed-in owners can manage OpenAI keys, review the audit log
and invite or remove bot admins. An invitation works once, expires after 24 hours
and grants no dashboard access.

Owners and bot admins can send `/import` in private chat, choose a collection if
prompted and send one sticker to add its entire set.

### API and dashboard types

The API generates [OpenAPI](http://127.0.0.1:4310/openapi.json) from its routes.
Explore it in [Swagger UI](http://127.0.0.1:4310/docs) or, after signing in,
[through the dashboard](http://127.0.0.1:5173/api/docs).

After changing the API contract, run `pnpm --filter @sticko/web gen:api` against
the default local API. The browser tests compare the [dashboard types](apps/web/src/types/openapi.ts)
with a fresh copy generated from the test API.

See the [glossary](GLOSSARY.md) for project terms and the [system design](docs/SYSTEM_DESIGN.md)
for how the bot and dashboard share the catalog.
