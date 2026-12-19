import type { Panel, SearchMode, SearchRequestMode } from '../../types/api'

export const searchModes: SearchMode[] = ['text', 'description', 'vector', 'agent']

export type SearchRun = {
  query: string
  // The collections the run searched and the characters every result had to show.
  scope: string
  // What the run read from the characters: every profile's names, and the species and stickers
  // of those in the scope (see castKey), or undefined if they could not load.
  cast: string | undefined
  panels: Partial<Record<SearchMode, Panel>>
}

export const scopeKey = (collections: string[]) => [...collections].sort().join(',')

// One key for what a run searched: its collections, then the characters it required.
export const searchKey = (collections: string[], characters: string[]) =>
  `${scopeKey(collections)}|${scopeKey(characters)}`

// A single-mode run joins the panels of an earlier run for the same query, scope and characters,
// so the admin can rerun one method without losing the other three. Anything else starts over,
// so a panel from before the characters changed never sits beside a fresh one. Characters that
// were unknown for one run and known for the other may have changed, so that starts over too.
export function mergeRun(
  previous: SearchRun | undefined,
  next: SearchRun,
  mode: SearchRequestMode,
): SearchRun {
  const sameSearch =
    previous?.query === next.query && previous.scope === next.scope && previous.cast === next.cast
  if (!previous || mode === 'compare' || !sameSearch) return next
  return { ...previous, panels: { ...previous.panels, ...next.panels } }
}

export const runPanels = (panels: Panel[]): SearchRun['panels'] =>
  Object.fromEntries(panels.map((panel) => [panel.mode, panel]))

export type Staleness = 'inputs' | 'cast'

// Why a run no longer answers the form: its query or collections changed, or the characters in
// its scope did, after an edit elsewhere or a reanalysis. A character's names count even when
// none is chosen, since the query can name one. When the characters were unknown on either side,
// nothing says they changed. Only a new run, started by the admin, brings the results up to date.
export function staleness(
  run: SearchRun | undefined,
  query: string,
  scope: string,
  cast: string | undefined,
): Staleness | null {
  if (run === undefined) return null
  if (run.scope !== scope || run.query !== query.trim()) return 'inputs'
  if (run.cast === undefined || cast === undefined) return null
  if (run.cast !== cast) return 'cast'
  return null
}

// Which modes returned each sticker, in mode order. Agreement only means something once all four
// modes have answered the same search, so a partial run finds none.
export function foundBy(run: SearchRun | undefined) {
  const found = new Map<string, SearchMode[]>()
  if (!searchModes.every((mode) => run?.panels[mode] !== undefined)) return found
  for (const mode of searchModes)
    for (const result of run?.panels[mode]?.results ?? [])
      found.set(result.id, [...(found.get(result.id) ?? []), mode])
  return found
}
