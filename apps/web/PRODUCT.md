# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Dashboard users curate Telegram sticker sets, correct identification mistakes and test searches.
They often repeat the same query after a change. Preserve their place in long lists and keep
the artwork in view while they decide between versions.

## Product Purpose

Help admins make stickers easy to find across languages. A useful result lets them trace a
match to the right character, appearance, lettering or intent. The
[glossary](../../GLOSSARY.md) defines these terms.

## Positioning

The dashboard manages the catalog shared with the bot. The search playground compares
lettering and description searches within selected collections. Local dashboards and production owners can also use
vector and agent searches. Make the selected collections visible throughout.

## Operating Context

Local development opens without sign-in by default. Local sign-in and read-only previews
are restricted to owners. Production accepts owners and invited admins. Keep Management
and Usage private to owners, including navigation, direct links and queue actions.
Admins redeem a single-use invitation in private chat and sign in with the same account.
Both roles can import Telegram sets by link and manage collections, characters and stickers.
When enabled, both roles can confirm analysis
for one sticker, a set or a collection. Online analysis supports static WebP stickers,
WebM videos and TGS stickers from Telegram. Each analysis uses one image for a still
sticker or four ordered frames for an animation. Show the eligible count, estimated
cost and sampling details before confirmation. Explain format restrictions beside
disabled actions. Both roles can retry failed or paused jobs, resume a stalled delivery,
check a stalled job and decide on proposed versions. A check never starts a paid analysis.
Let both roles correct and merge analysis fields. Only owners can manage API keys,
set the shared budget and reconcile charges in production. Support desktop workspaces and narrow phone screens. The API handles
Telegram and paid provider requests. Keep credentials on the server.

## Capabilities and Constraints

Import one regular Telegram set by share link. Let admins assign it to collections, add character
context and confirm an estimated cost before starting analysis. Keep the current version
searchable while a reviewer compares the new analysis with the current version.

## Brand Commitments

Use the [Stickoji album design](DESIGN.md). Give the original artwork visual priority and keep
status, controls and labels legible around it.

## Evidence on Hand

Use the local illustrations in `public/art` and synthetic test fixtures in `e2e/fixtures`.
Keep private sticker samples out of commits. Use observed results for performance and cost claims.

## Product Principles

- Separate reversible edits, paid actions and publication.
- Distinguish missing data from zero usage, empty results and failed requests.
- Show which method answered, any fallback and the agent's tool calls. Keep reasoning private.
- Preserve original lettering and user tags across interface languages.

## Accessibility & Inclusion

Target WCAG 2.2 AA. Provide keyboard access, visible focus, labeled controls, reduced motion
and status icons paired with text. Support English and Traditional Chinese in the interface
and mixed scripts in sticker content and queries.
