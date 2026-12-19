# Sticko glossary

## Access

- **Owner** — A Telegram account listed in server configuration. All owners share the same permissions. Only owners can sign in to the dashboard when sign-in is enabled.
- **Bot admin** — An invited Telegram user who can import sticker sets into collections in private chat. This role grants no dashboard access.
- **Audit history** — A shared, read-only record of administrative actions visible only to signed-in owners. A target ID remains useful after the target is removed.
- **Admin invitation** — A one-time private bot link issued by an owner. It expires in 24 hours. It does not subscribe the recipient to any collection.
- **Managed key** — An operator-funded OpenAI credential encrypted in PostgreSQL. Owners identify it by its masked suffix and stable ID.
- **Shared monthly budget** — The UTC spending estimate covering every key and paid operation. A reservation holds part of the allowance until settlement or reconciliation.

## Catalog and membership

| Term             | Meaning                                                                                                                                                                               |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Library          | All imported stickers, including unassigned ones.                                                                                                                                     |
| Sticker          | One distinct piece of artwork, static, animated or video. Identical originals share a record.                                                                                         |
| Sticker set      | A named group imported from Telegram. Sticko keeps a local snapshot of its members.                                                                                                   |
| Collection       | An administrator's selection of stickers. Several collections can contain the same sticker.                                                                                           |
| Set follow       | A collection includes the saved members of a set. It does not schedule upstream synchronization.                                                                                      |
| Direct inclusion | One sticker belongs to a collection independently of followed sets.                                                                                                                   |
| Exclusion        | One sticker stays out of a collection even if it belongs to a followed set.                                                                                                           |
| Inherit          | Clear a manual override and use the automatic membership or identification again.                                                                                                     |
| Subscription     | A user's choice to search a collection. It neither imports nor installs the set.                                                                                                      |
| Search scope     | The union of eligible stickers across selected collections, after applying each collection's overrides. Telegram restricts this to the user's subscriptions and deliverable stickers. |

## Identity and analysis

| Term                  | Meaning                                                                                                                           |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Character             | A shared identity with a stable ID, name, aliases and identifying features. A collection link makes it a candidate for analysis.  |
| Variant               | A distinct appearance of a character, such as a costume. It retains the same parent identity.                                     |
| Character binding     | A character's presence on a sticker, optionally with a variant. Explicit choices override inference.                              |
| Avatar or reference   | A profile picture or example selected from library stickers for display.                                                          |
| Context               | Set and collection notes and relevant character details supplied to future analyses.                                              |
| Lettering             | Text transcribed from the artwork in its original language.                                                                       |
| AI tag                | A descriptive label stored in an analysis revision.                                                                               |
| Manual tag            | An administrator's search label stored independently of analysis.                                                                 |
| Multilingual keywords | Search phrases grouped by language on a revision. They can express the same idea in different words.                              |
| Revision              | An immutable published analysis. The active revision supplies current searchable content.                                         |
| Proposal              | A reanalysis awaiting a decision. Keeping the current revision, accepting the proposal or merging fields resolves the review.     |
| Identification review | An acknowledgement that an administrator checked unidentified subjects on a revision. This is separate from approving a proposal. |
| Held charge           | An attempt with uncertain billing. Its reservation stays in place until reconciliation.                                           |

## Search

- **Collection prefix** narrows a query to one named collection.
- **Inline search** looks up keywords from a Telegram message composer. **Private search** accepts keywords and explicit AI requests in the bot chat.
- **Text search** matches lettering. **Description search** matches descriptive fields and search labels. **Vector search** compares text embeddings.
- **Agentic search** lets a model choose retrieval tools and select supported results. A **turn** is one user request. A **tool call** is one retrieval action within a turn. A **provider call** is one model or embedding request.

See the [dashboard product guide](apps/web/PRODUCT.md) for how these terms apply to the interface.
