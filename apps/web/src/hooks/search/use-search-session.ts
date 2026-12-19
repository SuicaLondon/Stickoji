import { useState } from 'react'
import { post } from '../../api/client'
import type { PostBody, SearchMode, SearchRequestMode } from '../../types/api'
import {
  castKey,
  chosenCharacters,
  scopedCharacters,
  stickersWithAll,
} from '../../utils/search/character-scope'
import {
  foundBy,
  mergeRun,
  runPanels,
  searchKey,
  staleness,
  type SearchRun,
} from '../../utils/search/search-run'
import {
  combinedRetry,
  type CombinedRetry,
  type RetryableQuery,
} from '../../utils/shared/combined-retry'
import { toggled } from '../../utils/shared/list'
import { isAnalyzed } from '../../utils/sticker/analysis'
import { useAccess } from '../app/use-access'
import { useAction } from '../app/use-action'
import { useRoute } from '../app/use-route'
import {
  useCharacterCatalog,
  type CharacterCatalogState,
} from '../characters/use-character-catalog'
import { useCollections, useScope } from '../collections/use-collections'
import { useStickerMap } from '../sticker/use-stickers'

type SearchRequest = PostBody<'/search'>

const listed = (value: string | null) => (value ?? '').split(',').filter((id) => id !== '')

// Required characters go with the request only when some are chosen.
function searchRequest(
  collections: string[],
  query: string,
  mode: SearchRequestMode,
  characterIds: string[],
): SearchRequest {
  const request: SearchRequest = { collections, query, mode }
  if (characterIds.length > 0) request.characterIds = characterIds
  return request
}

// What keeps the characters from loading while they are still unknown: the profiles and their
// bindings, or the scope their stickers are counted in when there are characters to count. A
// failed refresh of lists that already loaded blocks nothing, so it is not reported here.
function lookupFailure(
  catalog: CharacterCatalogState,
  scope: RetryableQuery,
  known: boolean,
  needed: boolean,
) {
  if (known) return undefined
  if (catalog.failed) return catalog.failed
  if (!needed) return undefined
  return combinedRetry([scope])
}

// Whether a run can rely on the characters it depends on. Chosen characters must have loaded. A
// query can also name a character, so without one chosen the characters must be known too,
// unless they failed to load: the query then searches without that check.
function charactersSettled(
  known: boolean,
  chosen: string[],
  cast: string | undefined,
  failed: CombinedRetry | undefined,
) {
  if (known) return true
  if (chosen.length > 0) return false
  return cast !== undefined || failed !== undefined
}

// The mode of the request in flight, if any. Compare runs all four modes at once.
function runningMode(searching: { isPending: boolean; variables: SearchRequest | undefined }) {
  if (!searching.isPending) return null
  return searching.variables?.mode ?? null
}

// The playground's query, collection scope, required characters and results. The URL keeps the
// scope, the characters and the last query searched; results stay in memory and are marked stale
// once the inputs change, or once the characters do: any profile's names, which a query can
// mention without choosing one, or the species and stickers of characters in the scope. A
// character only narrows the scope: every result must show it. Nothing ever reruns on its own.
export function useSearchSession() {
  const { canUseAiSearchAndDrafts: canUseAi } = useAccess()
  const { params, navigate } = useRoute()
  const collections = useCollections()
  const list = collections.data ?? []
  const stickers = useStickerMap()
  const known = new Set(list.map((collection) => collection.id))
  const selected = listed(params.get('in')).filter((id) => known.has(id))
  const scope = useScope(selected)
  const catalog = useCharacterCatalog()
  const scopeIds = new Set(scope.data?.stickerIds ?? [])
  const characters = scopedCharacters(catalog.entries ?? [], scopeIds)
  const charactersKnown = catalog.entries !== undefined && scope.data !== undefined
  const chosen = chosenCharacters(listed(params.get('ch')), characters, charactersKnown)
  const cast = castKey(catalog.entries, scope.data?.stickerIds)
  const failed = lookupFailure(
    catalog,
    scope,
    charactersKnown,
    chosen.length > 0 || (catalog.entries ?? []).length > 0,
  )
  const [query, setQuery] = useState(params.get('q') ?? '')
  const [run, setRun] = useState<SearchRun>()
  const searching = useAction((input: SearchRequest) => post('/search', input), [])
  const running = runningMode(searching)
  const text = query.trim()
  const key = searchKey(selected, chosen)
  const ready =
    text !== '' && selected.length > 0 && charactersSettled(charactersKnown, chosen, cast, failed)
  const analyzed = (scope.data?.stickerIds ?? []).filter((id) => isAnalyzed(stickers.get(id)))
  const panels = Object.values(run?.panels ?? {})
  let stale = staleness(run, query, key, cast)
  if (running !== null) stale = null

  function toggle(id: string) {
    navigate('search', { in: toggled(selected, id).join(','), q: text, ch: chosen.join(',') })
  }

  function toggleCharacter(id: string) {
    navigate('search', { in: selected.join(','), q: text, ch: toggled(chosen, id).join(',') })
  }

  // Drops a character filter that cannot load, at the admin's request only.
  function clearCharacters() {
    navigate('search', { in: selected.join(','), q: text, ch: '' })
  }

  function canRun(mode: SearchRequestMode) {
    if (!canUseAi && mode !== 'text' && mode !== 'description') return false
    return ready && (running === null || running === mode)
  }

  function search(mode: SearchRequestMode) {
    if (!canRun(mode) || running !== null) return
    navigate('search', { in: selected.join(','), q: text, ch: chosen.join(',') })
    searching.mutate(searchRequest(selected, text, mode, chosen), {
      onSuccess: (response) => {
        const next = { query: text, scope: key, cast, panels: runPanels(response.panels) }
        setRun((previous) => mergeRun(previous, next, mode))
      },
    })
  }

  return {
    collections: list,
    loaded: collections.isSuccess,
    selected,
    toggle,
    // Characters linked to stickers in the scope, with how many of them they appear on.
    characters,
    hasCharacters: (catalog.entries ?? []).length > 0,
    chosen,
    toggleCharacter,
    clearCharacters,
    // A lookup the character filter needs failed; the filter waits for a retry.
    charactersFailed: failed,
    // A link asks for characters that have not loaded yet, so search waits.
    charactersWaiting: !charactersKnown && chosen.length > 0,
    // Stickers in the scope that show every chosen character.
    withCharacters: stickersWithAll(catalog.entries ?? [], chosen, scopeIds).length,
    query,
    setQuery,
    ready,
    canUseAi,
    search,
    running,
    isRunning: (mode: SearchMode) => running === 'compare' || running === mode,
    // Whether a run button can act. The button of the run in flight stays enabled but busy, so
    // it keeps keyboard focus; the others wait for it.
    canRun,
    run,
    // Which modes found each sticker, so a result can show where the others agree.
    found: foundBy(run),
    error: searching.error,
    // Why the results no longer answer the form, if they do not.
    stale,
    partial: panels.some((panel) => panel.status === 'error'),
    // The size of the chosen scope, once known, and how much of it search can find.
    inScope: scope.data?.stickerIds.length,
    analyzed: analyzed.length,
    // The scope holds no analyzed sticker, so every mode will come back empty.
    emptyScope: scope.isSuccess && analyzed.length === 0,
    // Collections exist but none is chosen yet.
    needsScope: list.length > 0 && selected.length === 0,
    stickers,
  }
}

export type SearchSession = ReturnType<typeof useSearchSession>
