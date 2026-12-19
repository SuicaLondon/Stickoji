import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  libraryGroups,
  visibleGroups,
  type CollectionGroup,
} from '../../utils/library/library-groups'
import {
  filterStickers,
  type FilterContext,
  type LibraryFilter,
} from '../../utils/library/sticker-filter'
import { latestJobs } from '../../utils/queue/jobs'
import { drawerQuery, useMediaQuery } from '../app/use-media-query'
import { routeHref, useRoute } from '../app/use-route'
import { useCollectionPages } from '../collections/use-collection-pages'
import { useMembership } from '../collections/use-membership'
import { useAnalysisState } from '../queue/use-analysis-state'
import { useJobs } from '../queue/use-jobs'
import {
  useCharacterCatalog,
  type CharacterCatalogState,
} from '../characters/use-character-catalog'
import { useUnidentified } from '../characters/use-characters'
import { useActiveAnalyses, useStickers } from '../sticker/use-stickers'
import { useTileFocusReturn } from './use-tile-focus-return'

// The characters could not load: their profiles or bindings failed before they ever arrived. A
// failed refresh keeps what had loaded, and the library reports its stickers, sets and
// collections itself.
function charactersFailure(catalog: CharacterCatalogState) {
  if (catalog.entries !== undefined) return undefined
  return catalog.profilesFailed
}

// Everything the library screen shows: the stickers grouped by collection and sticker set, the
// characters on them, their state and the selection.
export function useLibrary() {
  const { params, navigate } = useRoute()
  const selectedId = params.get('sticker')
  const [filter, setFilter] = useState<LibraryFilter>('all')
  const [text, setText] = useState('')
  const stickers = useStickers()
  const all = useMemo(() => stickers.data ?? [], [stickers.data])
  const membership = useMembership()
  const { pageOf } = useCollectionPages()
  const jobs = latestJobs(useJobs().data)
  const analysis = useAnalysisState()
  const analyses = useActiveAnalyses(all)
  const catalog = useCharacterCatalog()
  const { data: unresolved } = useUnidentified()
  const unidentified = useMemo(
    () => new Set((unresolved ?? []).map((item) => item.stickerId)),
    [unresolved],
  )
  const context: FilterContext = { scopes: membership.scopes, analyses, unidentified }
  const visible = filterStickers(all, filter, text, context)
  const selected = all.find((sticker) => sticker.id === selectedId)
  const drawer = useMediaQuery(drawerQuery)
  const rememberTile = useTileFocusReturn(selected?.id ?? null, drawer)

  // Replace a stale deep link only once the catalog has loaded successfully.
  useEffect(() => {
    if (selectedId === null || selected || !stickers.isSuccess || stickers.isFetching) return
    window.location.replace(routeHref('library'))
  }, [selectedId, selected, stickers.isSuccess, stickers.isFetching])

  const close = useCallback(() => navigate('library'), [navigate])

  // Selecting the open sticker again closes the inspector.
  function select(id: string) {
    rememberTile()
    if (id === selectedId) close()
    else navigate('library', { sticker: id })
  }

  let groups: CollectionGroup[] | undefined
  if (membership.known) {
    const pages = libraryGroups({ ...membership, stickers: visible })
    groups = visibleGroups(pages, filter, text)
  }

  return {
    stickers,
    all,
    visible,
    groups,
    pageOf,
    membership,
    context,
    analysis,
    selectedJob: selected && jobs.get(selected.id),
    filter,
    setFilter,
    text,
    setText,
    selected,
    select,
    close,
    // Every character, so each set can show those on its stickers. None until they load.
    characters: catalog.entries ?? [],
    charactersFailed: charactersFailure(catalog),
    // The drawer is modal, so everything behind it leaves the keyboard order.
    covered: drawer && selected !== undefined,
  }
}
