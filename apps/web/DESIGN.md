---
name: Stickoji dashboard
description: A local sticker album for importing, checking, curating and searching stickers.
colors:
  canvas: '#fbf3e4'
  paper: '#fffdf8'
  sunken: '#f4e8d3'
  ink: '#2b1d14'
  ink-hover: '#4a3527'
  muted: '#6a5444'
  faint: '#7a6352'
  line: '#efe1c9'
  line-strong: '#dcc5a3'
  cover: '#b83a25'
  cover-hover: '#9e301d'
  cover-deep: '#8e2a19'
  cover-soft: '#fbe1d6'
  on-cover: '#ffe6dc'
  ok: '#2a6f37'
  ok-soft: '#e4f1df'
  warn: '#8a5300'
  warn-soft: '#fcecc8'
  danger: '#b42318'
  danger-soft: '#fbe3dc'
  info: '#2a5f8f'
  info-soft: '#e2edf5'
  teal: '#14a394'
  teal-ink: '#0b7268'
  berry: '#e0457b'
  berry-ink: '#b02a5c'
  sun: '#f2b61f'
  sun-ink: '#7a5800'
  grape: '#8a5ad6'
  grape-ink: '#6a3fbf'
  shadow-tint: '#5a3418'
typography:
  display:
    fontFamily: "'Fredoka Variable', ui-rounded, 'PingFang TC', 'Noto Sans TC', 'Microsoft JhengHei', sans-serif"
    fontSize: '1.75rem'
    fontWeight: 600
    lineHeight: 1.15
  heading:
    fontFamily: "'Fredoka Variable', ui-rounded, 'PingFang TC', 'Noto Sans TC', 'Microsoft JhengHei', sans-serif"
    fontSize: '1.25rem'
    fontWeight: 600
    lineHeight: 1.25
  title:
    fontFamily: "'Fredoka Variable', ui-rounded, 'PingFang TC', 'Noto Sans TC', 'Microsoft JhengHei', sans-serif"
    fontSize: '1rem'
    fontWeight: 700
    lineHeight: 1.35
  body:
    fontFamily: "'Nunito Variable', ui-rounded, system-ui, -apple-system, 'PingFang TC', 'Noto Sans TC', 'Microsoft JhengHei', 'Hiragino Sans', sans-serif"
    fontSize: '0.875rem'
    fontWeight: 400
    lineHeight: 1.5
    fontFeature: "'tnum'"
  small:
    fontFamily: "'Nunito Variable', ui-rounded, system-ui, -apple-system, 'PingFang TC', 'Noto Sans TC', 'Microsoft JhengHei', 'Hiragino Sans', sans-serif"
    fontSize: '0.8125rem'
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "'Nunito Variable', ui-rounded, system-ui, -apple-system, 'PingFang TC', 'Noto Sans TC', 'Microsoft JhengHei', 'Hiragino Sans', sans-serif"
    fontSize: '0.75rem'
    fontWeight: 700
    lineHeight: 1.4
  data:
    fontFamily: "ui-monospace, 'SF Mono', SFMono-Regular, Menlo, Consolas, monospace"
    fontSize: '0.75rem'
    fontWeight: 400
    lineHeight: 1.4
rounded:
  control: '0.75rem'
  slot: '1rem'
  panel: '1.5rem'
  full: '9999px'
spacing:
  tight: '0.375rem'
  gap: '0.5rem'
  panel: '0.75rem'
  section: '1rem'
  page: '1.25rem'
  page-wide: '2rem'
components:
  button-primary:
    backgroundColor: '{colors.cover}'
    textColor: '{colors.paper}'
    typography: '{typography.body}'
    rounded: '{rounded.full}'
    padding: '0 1rem'
    height: '2.5rem'
  button-primary-hover:
    backgroundColor: '{colors.cover-hover}'
  button-primary-disabled:
    backgroundColor: '{colors.sunken}'
    textColor: '{colors.faint}'
  button-secondary:
    backgroundColor: '{colors.paper}'
    textColor: '{colors.ink}'
    typography: '{typography.body}'
    rounded: '{rounded.full}'
    padding: '0 1rem'
    height: '2.5rem'
  button-secondary-hover:
    backgroundColor: '{colors.sunken}'
  button-ghost:
    textColor: '{colors.muted}'
    rounded: '{rounded.full}'
    padding: '0 1rem'
    height: '2.5rem'
  button-ghost-hover:
    backgroundColor: '{colors.sunken}'
    textColor: '{colors.ink}'
  button-danger:
    backgroundColor: '{colors.paper}'
    textColor: '{colors.danger}'
    rounded: '{rounded.full}'
    padding: '0 1rem'
    height: '2.5rem'
  button-danger-hover:
    backgroundColor: '{colors.danger-soft}'
  button-sm:
    typography: '{typography.small}'
    padding: '0 0.75rem'
    height: '2rem'
  button-icon:
    rounded: '{rounded.full}'
    size: '2rem'
  button-corner:
    rounded: '{rounded.full}'
    size: '1.5rem'
  nav-spine:
    backgroundColor: '{colors.cover}'
    textColor: '{colors.paper}'
    width: '15rem'
  nav-pill:
    textColor: '{colors.on-cover}'
    typography: '{typography.body}'
    rounded: '{rounded.full}'
    padding: '0 0.75rem'
    height: '2.5rem'
  nav-pill-hover:
    backgroundColor: '{colors.cover-hover}'
  nav-pill-active:
    backgroundColor: '{colors.canvas}'
    textColor: '{colors.cover-deep}'
  filter-chip:
    backgroundColor: '{colors.paper}'
    textColor: '{colors.ink}'
    typography: '{typography.small}'
    rounded: '{rounded.full}'
    padding: '0 0.75rem'
    height: '2rem'
  filter-chip-selected:
    backgroundColor: '{colors.cover-soft}'
    textColor: '{colors.cover-deep}'
  tag-chip-manual:
    backgroundColor: '{colors.cover-soft}'
    textColor: '{colors.cover-deep}'
    typography: '{typography.small}'
    rounded: '{rounded.full}'
    padding: '0 0.625rem'
    height: '1.75rem'
  tag-chip-ai:
    backgroundColor: '{colors.paper}'
    textColor: '{colors.muted}'
    typography: '{typography.small}'
    rounded: '{rounded.full}'
    padding: '0 0.625rem'
    height: '1.75rem'
  input-text:
    backgroundColor: '{colors.paper}'
    textColor: '{colors.ink}'
    typography: '{typography.body}'
    rounded: '{rounded.control}'
    padding: '0 0.5rem'
    height: '2.5rem'
  input-search:
    backgroundColor: '{colors.paper}'
    textColor: '{colors.ink}'
    typography: '{typography.body}'
    rounded: '{rounded.full}'
    padding: '0 0.75rem 0 2.25rem'
    height: '2.5rem'
  page-panel:
    backgroundColor: '{colors.paper}'
    rounded: '{rounded.panel}'
    padding: '1.25rem'
  slot:
    backgroundColor: '{colors.sunken}'
    rounded: '{rounded.slot}'
  sticker-tile:
    rounded: '{rounded.slot}'
    padding: '0.25rem'
  sticker-tile-selected:
    backgroundColor: '{colors.cover-soft}'
  collection-card:
    backgroundColor: '{colors.paper}'
    rounded: '{rounded.panel}'
    padding: '0.5rem'
  new-collection:
    rounded: '{rounded.panel}'
    padding: '0.5rem'
  set-photo:
    backgroundColor: '{colors.sunken}'
    rounded: '{rounded.control}'
    padding: '0.375rem'
    size: '4rem'
  search-panel:
    backgroundColor: '{colors.paper}'
    rounded: '{rounded.panel}'
  mode-chip-text:
    textColor: '{colors.teal-ink}'
    typography: '{typography.small}'
  mode-chip-description:
    textColor: '{colors.berry-ink}'
    typography: '{typography.small}'
  mode-chip-vector:
    textColor: '{colors.sun-ink}'
    typography: '{typography.small}'
  mode-chip-agent:
    textColor: '{colors.grape-ink}'
    typography: '{typography.small}'
  notice-warn:
    backgroundColor: '{colors.warn-soft}'
    textColor: '{colors.ink}'
    typography: '{typography.small}'
    rounded: '{rounded.control}'
    padding: '0.5rem 0.75rem'
  progress-well:
    backgroundColor: '{colors.canvas}'
    rounded: '{rounded.control}'
    padding: '0.75rem 1rem'
  progress-track:
    backgroundColor: '{colors.sunken}'
    rounded: '{rounded.full}'
    height: '0.375rem'
  progress-indicator:
    backgroundColor: '{colors.info}'
    rounded: '{rounded.full}'
    height: '0.375rem'
  picker-dialog:
    backgroundColor: '{colors.paper}'
    rounded: '{rounded.panel}'
---

# Design System: Stickoji dashboard

## Overview

**The Sticker Album**

Give each sticker a sunken sand slot on a warm white page. Let its artwork cast a shadow from its own outline. Keep catalog codes and status marks on a strip below the slot. The tomato-red cover holds navigation and sets the color of the primary action. Reuse the same slot at different sizes for group photos, thumbnails and the inspector.

See [Product](PRODUCT.md) for design goals and [the theme](src/styles.css) for the implemented tokens.

## Colors

A warm, papery palette of cream, sand and brown ink, with one tomato-red cover and four bright sticker colors kept on a short leash.

### Primary

- **Album Cover Red** (#b83a25): the navigation spine, selection rings and the one primary action per screen. White text on it reaches 5.72:1.
- **Cover Hover** (#9e301d): hover for primary buttons and inactive navigation pills.
- **Cover Deep** (#8e2a19): the focus outline, the active navigation pill's text, selected chip text, inline links on the page and count badges on the spine.
- **Cover Soft** (#fbe1d6): the selected-tile ground, selected filter chips, manual tags and the text selection highlight.
- **On-Cover Blush** (#ffe6dc): inactive navigation text on the spine (about 4.7:1 on cover).

### Secondary (sticker colors, Search only)

- **Teal** (#14a394) / **Teal Ink** (#0b7268): original-lettering search.
- **Berry** (#e0457b) / **Berry Ink** (#b02a5c): description search.
- **Sunflower** (#f2b61f) / **Sunflower Ink** (#7a5800): vector search.
- **Grape** (#8a5ad6) / **Grape Ink** (#6a3fbf): agentic search.

The bright value is the swatch (panel tab, dot); the `-ink` value is the text color and passes AA on every surface.

### Tertiary (state colors)

- **Ok Green** (#2a6f37 on #e4f1df): completed and analyzed, and search keywords a compared version adds.
- **Warn Amber** (#8a5300 on #fcecc8): paused for budget and held for reconciliation, search keywords a compared version drops, and values the API would refuse.
- **Danger Red** (#b42318 on #fbe3dc): failed jobs, errors and irreversible actions.
- **Info Blue** (#2a5f8f on #e2edf5): queued, running, pending review and clarification prompts.

### Neutral

- **Cream Canvas** (#fbf3e4): the album page ground behind everything; the active navigation pill.
- **Page White** (#fffdf8): page panels, inputs, secondary buttons, the inspector.
- **Sand Slot** (#f4e8d3): sunken slots, skeletons, hover grounds, disabled primaries.
- **Brown Ink** (#2b1d14): primary text. **Ink Hover** (#4a3527) for hovered ink.
- **Muted Ink** (#6a5444): secondary copy, catalog numbers, placeholders; 6.97:1 on paper.
- **Faint Ink** (#7a6352): hints, empty copy, icons and input borders; 4.64:1 on sunken, at least 3:1 as a border against paper.
- **Line** (#efe1c9) and **Line Strong** (#dcc5a3): dividers, chip and secondary-button borders, dashed empty-slot outlines, the scrollbar.
- **Shadow Tint** (#5a3418, used as `rgb(90 52 24 / alpha)`): the only shadow color, in page, float, slot and sticker-float shadows.

### Named Rules

**The Cover Rule.** Solid cover red is for navigation, selection and the one primary action per screen. Nothing else is filled with it; cover-soft tints mark selected or owned states only.

**The Danger Rule.** Danger red is only for irreversible actions and failures. Destructive buttons stay outlined (danger at 45% border on paper) and physically separated from their neighbors.

**The Sticker Color Rule.** Teal, berry, sun and grape belong to the four search modes in Search and nothing else: never focus, selection, state, links or decoration. A fallback panel shows both its own color and the color of the mode that answered.

## Typography

**Display Font:** Fredoka Variable (with ui-rounded and the system CJK faces)
**Body Font:** Nunito Variable (with ui-rounded, system-ui and the system CJK faces)
**Label/Mono Font:** ui-monospace, SF Mono, Menlo, Consolas

**Character:** Fredoka's soft round strokes give titles the feel of album lettering; Nunito keeps UI text rounded but readable at 14px. Both are self-hosted via `@fontsource-variable/fredoka` and `@fontsource-variable/nunito`. Traditional Chinese falls through to PingFang TC, Noto Sans TC or Microsoft JhengHei.

### Hierarchy

- **Display** (Fredoka 600, 1.75rem, 1.15): page titles, one per screen, balanced.
- **Heading** (Fredoka 600, 1.25rem, 1.25): the wordmark, dialog titles and empty-state titles.
- **Title** (Fredoka 700, 1rem, 1.35): section and panel titles, fieldset legends.
- **Body** (Nunito 400, 0.875rem, 1.5, tabular numbers): default text, medium buttons, navigation pills.
- **Small** (Nunito 400, 0.8125rem, 1.45): chips, tags, notices, status marks, small buttons, secondary copy.
- **Label** (Nunito 700, 0.75rem, 1.4): format badges (uppercase) and short labels.
- **Data** (monospace 400, 0.75rem, 1.4): catalog codes, costs, timings, token counts, scores.

### Named Rules

**The Monospace Rule.** Monospace is only for codes, costs, timings and tokens (and their kin: scores, ranks, budget inputs). Never for prose, labels or headings.

**The Rounded Voice Rule.** Titles are Fredoka; everything the admin reads or operates is Nunito. Do not set body copy in Fredoka.

## Layout

From 64rem, `grid-cols-shell` puts a 15rem navigation spine beside `minmax(0, 1fr)`. Smaller screens use a red top bar with wrapping navigation pills. Page padding grows from 1.25rem to 2rem at 64rem. Filters and the primary action sit beside the display title.

Grids: `grid-cols-tiles` (`repeat(auto-fill, minmax(8.5rem, 1fr))`) for the library slot grid inside a page panel with a 0.5rem gap; `grid-cols-results` (`minmax(6rem, 1fr)`) for the stickers of a set on a collection's page and in the picker; `grid-cols-shelf` (`minmax(min(14rem, 50% - 0.5rem), 1fr)`) for the collection cards, so a phone still shows two across; `grid-cols-inspector` (`minmax(0, 1fr) 26rem`) puts the inspector page beside the grid from 80rem, and below that the inspector is a right-hand modal drawer (max 28rem) over the page, which dims under an ink backdrop at 30% like a dialog's: a click on the dimmed page closes the drawer. Search uses one column, two from 48rem and four equal lanes (`grid-cols-panels`) from 80rem. Each lane is a four-row subgrid (`row-span-4 grid-rows-subgrid`), so lanes in one row share their header, metrics and result rows and every result list starts on the same line. Breakpoints: 48rem, 64rem, 80rem. Spacing rhythm: 0.375rem, 0.5rem, 0.75rem, 1rem, 1.25rem, 2rem.

The document never scrolls. Each scroll area (the main area, the library list, the inspector, the picker list) is positioned, so the visually hidden text inside it stays inside it.

### Named Rules

**The One Row Rule.** Every group of stickers, at every level, opens with the same row (`GroupHeader`): its photo, its name over one line of facts, then its actions at the right end. All three parts center on the row. Below 40rem the actions take a row of their own.

**The Column Rule.** Controls that share a row share one height: 2.5rem beside a page title, 2rem everywhere else. The same control sits in the same order in every row, so it forms a column down the page, and a disclosure's chevron ends on the content's right edge.

## Elevation & Depth

Depth is physical and warm: page panels sit slightly above the cream canvas, slots sink into them, and sticker artwork floats above its slot. All shadows use the shadow tint `rgb(90 52 24 / alpha)`; there are no gray or black shadows.

### Shadow Vocabulary

- **Page** (`box-shadow: 0 1px 2px rgb(90 52 24 / 0.06), 0 8px 24px rgb(90 52 24 / 0.08)`): page panels, search lanes, the inspector, primary buttons, the active navigation pill.
- **Float** (`box-shadow: 0 4px 10px rgb(90 52 24 / 0.12), 0 18px 40px rgb(90 52 24 / 0.18)`): dialogs (the confirm dialog, the analysis context editor and the sticker picker), the inspector drawer below 80rem and the character preview.
- **Slot** (`box-shadow: inset 0 2px 4px rgb(90 52 24 / 0.08)` on sunken): the `slot` utility.
- **Sticker float** (`filter: drop-shadow(0 2px 2px rgb(90 52 24 / 0.16)) drop-shadow(0 6px 8px rgb(90 52 24 / 0.12))`): artwork at rest; hover lifts 3px with a deeper drop shadow, selection (`data-lifted`) lifts 5px.

### Named Rules

**The Alpha Edge Rule.** Artwork casts its shadow from its own alpha edge with `drop-shadow`, never a `box-shadow` rectangle.

**The Still Album Rule.** Under `prefers-reduced-motion: reduce` the slot lift is disabled (no translate, no transition), and spinners and shimmer stop. Animated previews in Library and Collections start still under this preference. Play previews and Pause previews share one setting across both pages. Put the control beside the language switch and repeat it for moving stickers in the inspector and review or comparison sheet so it remains reachable when the page behind is inert.

## Shapes

Use full pills for buttons, chips, tags and navigation. Inputs and selects use the 0.75rem control radius, slots and tiles use 1rem, and panels, lanes, dialogs and empty states use 1.5rem. Empty slots and the library's loose page have a 2px dashed line-strong border.

## Components

### Buttons

Tactile, rounded pills.

- **Shape:** full pill (9999px), 1px border, bold Nunito.
- **Primary:** cover (#b83a25) with paper text and the page shadow, 2.5rem tall, 0 1rem padding; one per screen. Hover cover-hover (#9e301d).
- **Disabled primary:** sand (#f4e8d3) ground, faint text, line-strong border, no shadow, at 60% opacity. Never a washed-out pink.
- **Secondary:** paper with a line-strong border and ink text; hover sand.
- **Ghost:** transparent with muted text; hover sand and ink.
- **Danger:** paper with a danger border at 45% and danger text; hover danger-soft. Only for irreversible actions.
- **Small:** 2rem tall, 0 0.75rem padding, small text.
- **Icon and corner:** square, 2rem and 1.5rem, so a lone mark centers in its circle. Icon buttons sit beside small buttons; corner buttons sit on a sticker's slot.
- **Busy:** a spinning loader beside the label, `aria-busy` and `aria-disabled`, at 60% opacity; activation is ignored. A busy button never takes the `disabled` attribute, so keyboard focus stays on it while its request runs.
- **Unavailable:** `aria-disabled` at 60% opacity, for an action that has to wait. It keeps its place, its size and keyboard focus, and its title says why. Only a form's submit button with nothing to submit is `disabled`.
- **Focus:** the global 2px cover-deep outline, offset 2px.

### Chips

- **Filter and scope chips:** 2rem pills, paper with a line-strong border and ink text; selected chips turn cover-soft with a cover border and cover-deep text and set `aria-pressed`. Counts sit inside at 75% opacity. A chip whose change is being saved is busy like a button (spinner, `aria-busy`, `aria-disabled`, 60%); while it saves, its neighbors are `aria-disabled` too, so changes apply one at a time.
- **Tag chips:** 1.75rem pills. Manual tags are cover-soft with a cover border, cover-deep text and a pen mark; AI tags are paper with line-strong border, muted text and a spark mark.
- **Mode chips (Search only):** a 0.625rem dot in the mode swatch color beside the mode name in its `-ink` color, small bold.

### Cards / Containers

- **Corner Style:** 1.5rem page panels.
- **Background:** paper on the cream canvas.
- **Shadow Strategy:** the page shadow; float only for dialogs, the drawer and the character preview.
- **Border:** none. Panels separate by shadow and tone. Two exceptions carry meaning: the library's loose page has a dashed line-strong edge and no shadow, and a held-charge card has a 1px warn border at 30%.
- **Internal Padding:** 0.75rem for slot grids, 1.25rem for forms and dialogs.
- Inside a panel, group with canvas-tinted wells (import progress), line hairlines (library sets, a lane's results) or sand slots, never another bordered card.

### Inputs / Fields

- **Style:** paper ground with a 1px faint (#7a6352) border for 3:1 non-text contrast. Text inputs and selects use the 0.75rem radius; search and query inputs are full pills with a leading faint icon (padding-left 2.25rem or 2.5rem). Placeholders are muted. Number and cost inputs are monospace.
- **Focus:** the 2px cover-deep outline, offset 2px. The caret is cover red.
- **Checkboxes and radios:** `accent-color` cover.

### Navigation

The spine places the Stickoji illustration beside the Fredoka wordmark, with seven 2.5rem navigation pills and a language switch at the bottom. The compact top bar uses 2.25rem pills with short labels and no icons. Pills share each row equally.

Use on-cover text, cover-hover on hover and a paper focus outline. The current page uses `aria-current="page"`, a cream ground, cover-deep text and the page shadow. Library and Queue show nonzero badges in on-cover on cover-deep, switching to cover-deep on cover-soft for the current page.

### Sticker Tile (signature)

An album slot. A 0.25rem-padded button (1rem radius) holds a sunken sand slot (0.75rem radius, inner shadow) with the artwork floating in it (`sticker-float`), and a 1.75rem label strip with the monospace catalog code, the format for moving stickers and the status mark. Hover tints the tile canvas and lifts the art 3px; hovering or focusing shows the lettering in an ink pill at 85% across the top. Selected tiles take cover-soft with a 2px cover ring and lift 5px. Focus is a 2px ink outline offset 4px, so focus and selection stay distinct.

### Search Lane (signature)

A paper panel (1.5rem radius, page shadow) topped by a 0.375rem color tab in the mode swatch; a fallback lane splits the tab between its own color and the answering mode's color. The header holds the mode chip as the lane's `h2` (title size) and a small secondary Run button whose accessible name adds the mode ("Run Lettering"); the mode hint sits under it in data size. The second row holds the status line (fallback "answered by" with both mode chips, error or clarification), the provider message, the metrics as plain term/value rows in data size (values monospace, right-aligned) and, for the agent, the numbered tool calls. A line hairline opens the result rows: a monospace rank hidden from assistive technology, a 3rem sticker thumbnail, the lettering (or description) in semibold small text, and the monospace score with the agreement dots. The one cover-red action on the page is Compare all four in the form.

**Agreement dots.** After all four modes have answered the same search, each result shows four 0.5rem dots in lane order: filled with a mode's swatch where that mode found the sticker, a line-strong ring where it did not. Position carries the meaning as well as color, and the row names the other modes in words for assistive technology. A partial run shows no dots.

**Linked results.** Hovering or focusing a result sets `data-linked` on every row for the same sticker in all four lanes (the `linked` variant): they take the sand ground and their animated artwork plays.

### Photos (signature)

A collection or a sticker set is known by one of its stickers, floating in a sand slot.

- **Set photo:** the set's first sticker in a 4rem slot, the same on a collection's page and in the picker, whether or not the collection includes that sticker. Independent stickers share no set, so the first one listed stands in.
- **Collection cover:** the first sticker on the collection's page that no earlier collection already uses, so collections that share a set still look different. It fills its card on the shelf, leads the title on the collection's page in a paper frame, and is 3rem in the library. An excluded sticker is never the cover.
- **Empty and unknown:** an empty collection keeps a 2px dashed line-strong slot with a faint layers mark. While its contents load, or after they fail to, the slot stays plain, so it never claims to be empty.

### Character Preview

In the inspector, a character's name links to its profile wherever it appears: in the analysis's Characters fact when the analysis matched that name to a profile, and in the linked characters. A pointer resting 300ms on the name, or keyboard focus on it, opens a preview of how the character looks: a paper card (1.5rem radius, 0.5rem padding, the float shadow) with the character's photo in the page-size slot, its name in title-size Fredoka beside the species tag, its aliases in muted small text, its visual features in ink (up to five lines) and its sticker and set counts in data size. A group sticker cannot show which character is which, so the features carry the identification. A name the analysis did not match, such as "cat", stays plain text, since there is no profile to show. The card floats 0.75rem beside the inspector, 24rem wide and level with the name (top to top in the upper half of the screen, bottom to bottom in the lower half), so it never covers the inspector; without that room, on a phone, it spans the inspector 0.75rem in from its edges, under or over the name. It holds nothing to press and describes the name (`role="tooltip"`, `aria-describedby`). The pointer can cross to it; leaving both closes it after 150ms. Escape closes only the card, so a drawer around it stays open, and scrolling or resizing closes it. It fades and settles from 98% in 150ms ease-out, without motion when reduced.

### Search Keywords

Give search keywords a separate canvas well with a text-search mark, a 0.75rem radius and 0.75rem by 0.625rem padding. Show English, Traditional Chinese, Simplified Chinese and Japanese with the interface language first. Each row starts with a 3.5rem column for the native language name in muted bold data type. Give each name and phrase its own `lang`. Separate terms with faint middle dots. Keep phrases up to 24 characters together, counting wide characters twice. Let longer ones wrap.

Show None for an empty language. If a revision predates keywords, replace the rows with “Not generated for this revision.” Each version displays only its own terms.

Side by side, in a review or Compare, the two versions' rows line up language by language from 48rem. Terms both versions have step back to muted; a term only the proposal or later revision has is marked added (ok-soft wash, ok text, a leading +) and one only the current or earlier version has is marked removed (warn-soft wash, warn text, a leading −), as `ins` and `del` with the word for screen readers. Terms compare by value, in any order. Beside a version without keywords nothing is marked, since that version says why.

The correction editor is one box per language, the interface language first, two columns from 40rem: the language name and a count against the limit (8/12, bold warn past it) over a text area of one term per line that grows with its terms. Terms are normalized as the API normalizes them, and anything it would refuse (more than 12 terms, a term over 64 characters, a term listed twice) is named in warn text under that language's box and blocks saving, while the shared hint stays under all four.

### Analysis Action (signature)

Use `StartAnalysis` for collections, sets and stickers. The secondary Start analysis pill has a spark mark and is 2.5rem beside a page title or 2rem in a group, inspector or receipt. Reanalyze can sit beside it for a partially analyzed group. Hide Start analysis once every sticker has an analysis.

Show the eligible count, estimated cost and scope in the confirmation dialog. A set action covers the whole set. Offer Close when nothing is eligible and Retry when the preview fails. Announce the actual queued count without moving the button.

**Analysis marks.** Show nonzero counts for analyzed, in queue, failed and ready stickers. The queue count includes held and paused work.

### Analysis Review

A reanalysis waits for the admin instead of replacing the analysis. The inspector's analysis row then shows the Pending review mark and a cover-red Review proposal in the analysis button's place, over a muted line saying search keeps the current version; the queue's row for that job offers Review. Both open one sheet, the Sticker Picker's modal at up to 64rem and the viewport's full height, so switching views never moves it, titled "Review analysis" and kept in the link (`analysis=review`) so a refresh keeps it open.

The artwork stays in view: a 13rem column with a square slot and the catalog code beside the versions from 48rem, and a paper bar pinned under the title on a phone. A legend names each version by source and time (Revision N, Reanalysis or Manual correction, with the model in data size) and holds a Use all toggle chip for each whole version. Fields that differ come first under "Changed N", each a group of two radio boxes (0.75rem radius, line-strong border, the value inside; checked turns cover-soft with a cover border); the rest follow under "Same in both versions N", their shared value shown once. Every field has a ghost Correct that adds a third box, "Your correction", with its editor: lists one per line, keywords one box per language (see Search Keywords), linked characters removable and unidentified subjects renameable. Discard returns the field to the version it came from. Preview result shows the analysis as the inspector will, with the fields taken from the proposal and the corrected ones named above it. Manual tags and the admin's character links sit apart in a canvas well, "Not part of this review".

The footer names affected collections once membership is known. If the lookup fails, show Retry and preserve that option after publication. Explain when publishing queues a paid embedding, when a keyword-only change reuses the current one and that keeping costs nothing. Publish proposal or Publish combination is the primary; Keep current version is secondary, and becomes the primary once the choices add up to the current version. An identical proposal keeps Keep as the primary and can still be published whole. Decide later closes the sheet (the title's close mark does on a phone). After a decision the sheet shows Progress Steps: decision saved, embedding (with the queue's Retry if it stops) and search. Without a proposal, Correct beside the Analysis heading opens the same sheet as "Correct analysis", where saving creates a proposal and never publishes. Compare beside the revision history opens the same layout read-only: two revision selects, the differing fields side by side in canvas wells and the shared ones once.

### Library Pages

A collection panel opens with its cover, a Fredoka heading, sticker count, analysis marks, Edit and the analysis controls. Give each set a title-sized header, aligned actions and a `grid-cols-tiles` grid. Separate sets with hairlines. Show the characters in each set as small sand pills with a photo, a profile link and a count, most frequent first. Counts reflect the current filters. Set analysis still covers the whole source set.

List followed sets first, then sets with selected stickers, then independent stickers. Group unassigned stickers on a loose page with a dashed edge and no shadow. Keep actions on the individual sets. A collection filter shows only the selected collection.

### Collection Shelf

Collections open on a shelf (`grid-cols-shelf`) of cards: a paper panel with 0.5rem padding and the page shadow, the cover in a square slot, the heading-size name on up to two lines, and one line with the number of sticker sets, the number of stickers and the analysis marks. The whole card is one link. Hover or focus raises the float shadow. When playback is enabled, animated covers and sticker tiles play when visible, stop offscreen and restart when they return. The shelf ends with the New collection card, a dashed line-strong panel of the same size holding the name field and Create, the shelf's one cover-red action. Creating a collection opens its page.

### Collection Page

A small ghost link leads back to All collections. Beneath it the cover (7rem, 5rem on a phone) in a paper frame leads the display-size name and the collection's facts, with Start analysis, Analysis context and the cover-red Add stickers at the right, in that order. On a phone the three share the width of their rows.

Only the sets the collection draws from are listed, each in its own page panel: the set photo, the name with the Following badge, "N of M included" with the marks of the included stickers and the other collections that hold them, then Start analysis, Follow or Unfollow (one width for both) and a chevron that folds the set. The stickers fill a `grid-cols-results` grid, each laid out like a Sticker Tile: a square slot with the artwork, then its catalog code and status mark. Selecting one opens it in the library.

**Membership marks.** A corner button takes a sticker out: × excludes it from a followed set or drops its own pick. It would cover the artwork on every tile, so it shows on hover and focus, and always on touch screens. An excluded sticker keeps its slot with its artwork at 35% and grayscale, an "Excluded" paper pill at the foot of the slot, and a restore mark that always shows. Only the artwork fades, so text keeps its contrast.

### Sticker Picker

Add stickers opens a native modal dialog (1.5rem radius, float shadow, ink backdrop at 30%, up to 48rem wide; the whole screen below 48rem). The heading-size title names the destination collection, with the collection's size beneath it and a close mark beside it; Done, the dialog's one cover-red action, sits in a footer behind a hairline. Only the list between them scrolls. It starts with a Small hint, then one group per sticker set and the independent stickers, hairline-divided: the set photo, the name, "N of M included", a secondary Add set pill, and a ghost Choose stickers disclosure. A followed set shows its Following badge in the pill's place. A Small hint counts the excluded stickers that stay out after the set is added.

An open group lists its stickers in the same slots as the collection's page. The whole slot is a checkbox with a round corner mark: an ok-green check while the sticker is in the collection, a restore mark while it is excluded, and a plus on hover, focus and touch screens for any other. Selecting a chosen sticker takes it out again.

### Held Charge Card

Use one page panel per held charge, sorted by hold time, with a 1px warn border at 30% opacity. Show the status mark, operation, hold time, reserved amount and key source. Include the job ID when present. If a sticker is available, show its thumbnail and link its catalog code to the library. Use monospace for the amount, job ID and catalog code.

Use an ordered list with amber number markers. Hide the duplicate markers from assistive technology. First, ask the owner to check provider billing at the charge's UTC time. Then require confirmation before recording the verified cost. Replace the steps with an ok notice and Done. Show Retry job before Done only when the failed job matches this charge. Focus Done either way and keep it in place, so a second press never starts a paid retry. With no held charges, show “No held charges.” beside the section title.

### Telegram Set Preview

Place the share-link field and Preview set in a page panel with a title-size heading and Small supporting text. Once a preview appears, move Preview set to secondary and make Import or Use saved set the primary action. Name the set in heading type with a sticker count. Up to three samples and a dashed remaining-count slot share four columns on a phone. At 40rem each slot becomes 7rem.

Keep the samples visible while an indeterminate Progress Steps bar replaces the notice. Keep the preview after an error so the admin can retry. Reusing a saved set skips the download.

The receipt separates Import and Analysis. Import queues no analysis. Place collection chips and the manual analysis action below a hairline. Show existing jobs by state and each sticker's latest job with a thumbnail, monospace code, status, stage or error and any recovery action. Fold lists longer than six rows behind a disclosure.

### Progress Steps

The stages of a longer task as an ordered list in a canvas well (0.75rem radius) inside its panel. Each step has its own mark shape: a clock for waiting (faint), a spinning loader for active (info), a check for done (ok), a minus circle for skipped (faint) and a triangle for work that needs attention (warn). The step name is bold Small ink, its status muted Small, and an aside (the queue's live indicator) sits at the right of the name. Work of unknown size shows an indeterminate bar: a third-width info segment sweeping along a 0.375rem sand track every 1.6s with the out-quart ease, labelled with what is being imported and carrying no value. Under reduced motion it holds still at full width and 40% opacity, and the status text carries the state.

### Status Mark

Use a faint dashed circle for unanalyzed stickers. In info blue, show a clock for queued work, a spinner for running work and a checked clipboard for pending review. Amber pause and hand marks distinguish paused and held jobs. Use a danger slashed circle for failures and a green checked circle for completed jobs or analyzed stickers. Align the icon with the first line of text. Give icon-only tiles an accessible label.

### Notice

A 0.75rem-radius box in the state's soft ground with a 25-30% state border, the state icon and ink text; danger notices are `role="alert"`, others `role="status"`. The icon stays with the first line, and an action such as Retry centers on the whole message.

### Empty States and Skeletons

Pair a Fredoka heading and muted copy with the local album or search illustration, or place a faint icon inside a dashed slot tilted -3deg. Loading skeletons use 1rem sand slots with a 1.4s shimmer down to 50% opacity. Disable shimmer and the artwork lift under reduced motion.

## Do's and Don'ts

- Reuse `GroupHeader` for each sticker group. Match control heights and keep buttons still when status text changes.
- Distinguish keyboard focus from selection. Use a 2px cover-deep outline on controls and an ink outline offset by 4px on tiles.
- Maintain the contrast floors of 6.97:1 for muted on paper, 4.64:1 for faint on sunken, 5.72:1 for white on cover and about 4.7:1 for on-cover on cover.
- Keep disabled primaries sand with faint text. Separate destructive actions from neighboring controls.
- Serve fonts and artwork locally.
