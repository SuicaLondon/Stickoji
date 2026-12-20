import { useMemo, useState, type ComponentType } from 'react'
import {
  canEditCatalog,
  hostedDashboard,
  hostedStickerAnalysis,
  stickerMediaEnabled,
} from './dashboard'
import { useAccess } from './hooks/app/use-access'
import { useI18n } from './hooks/app/use-i18n'
import { SessionGate } from './components/shell/session-gate'
import { SideNav } from './components/shell/side-nav'
import { StickerPlayback } from './components/sticker/sticker-art'
import { drawerQuery, useMediaQuery } from './hooks/app/use-media-query'
import { useRoute, type Page } from './hooks/app/use-route'
import { useJobs, useQueueSync } from './hooks/queue/use-jobs'
import { useStickers } from './hooks/sticker/use-stickers'
import { CharactersPage } from './pages/characters-page'
import { CollectionsPage } from './pages/collections-page'
import { ImportPage } from './pages/import-page'
import { LibraryPage } from './pages/library-page'
import { ManagementPage } from './pages/management-page'
import { QueuePage } from './pages/queue-page'
import { SearchPage } from './pages/search-page'
import { UsagePage } from './pages/usage-page'
import { isOpen } from './utils/queue/jobs'

const views: Record<Page, ComponentType> = {
  library: LibraryPage,
  import: ImportPage,
  collections: CollectionsPage,
  characters: CharactersPage,
  queue: QueuePage,
  search: SearchPage,
  usage: UsagePage,
  management: ManagementPage,
}

export function App() {
  return (
    <SessionGate>
      <Dashboard />
    </SessionGate>
  )
}

function Dashboard() {
  const { canOpen } = useAccess()
  const { messages } = useI18n()
  const { page: requested, params } = useRoute()
  let page = requested
  if (!canOpen(page)) page = 'library'
  const reduceMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
  const [playbackOverride, setPlaybackOverride] = useState<boolean>()
  const jobs = useJobs()
  const stickers = useStickers()
  const album = page === 'library' || page === 'collections'
  const hasMotion = album && stickerMediaEnabled && stickers.data?.some((item) => item.moving)
  const playback = useMemo(() => {
    if (!hasMotion) return
    const playing = playbackOverride ?? !reduceMotion
    return {
      playing,
      toggle() {
        // Returning to the system default lets later preference changes take effect.
        const next = !playing
        if (next === !reduceMotion) setPlaybackOverride(undefined)
        else setPlaybackOverride(next)
      },
    }
  }, [hasMotion, playbackOverride, reduceMotion])
  // Only a mounted sticker drawer can take over keyboard navigation.
  const selectedId = params.get('sticker')
  const drawerOpen =
    useMediaQuery(drawerQuery) &&
    page === 'library' &&
    selectedId !== null &&
    stickers.data?.some((sticker) => sticker.id === selectedId)
  useQueueSync(jobs.data, stickers.data)
  const View = views[page]
  return (
    <StickerPlayback.Provider value={playback}>
      <div className="flex h-screen flex-col lg:grid lg:grid-cols-shell">
        <div inert={drawerOpen} className="lg:min-h-0">
          <SideNav
            current={page}
            badges={{ library: stickers.data?.length, queue: jobs.data?.filter(isOpen).length }}
          />
        </div>
        {/* A collection's or a character's page is a place of its own, so it opens scrolled to its
          top. Every scroll area is `relative`: it then holds its visually hidden text, which would
          otherwise stretch the document behind it. */}
        <main
          key={`${page}/${params.get('tab') ?? ''}/${params.get('collection') ?? ''}/${params.get('character') ?? ''}`}
          className="relative flex min-h-0 flex-1 flex-col overflow-y-auto"
        >
          {hostedDashboard && (
            <p className="bg-warn-soft px-5 py-2 text-small text-warn lg:px-8">
              {hostedStickerAnalysis && messages.app.hostedAnalysis}
              {canEditCatalog && !hostedStickerAnalysis && messages.app.catalog}
              {!canEditCatalog && messages.app.preview}
              {!stickerMediaEnabled && <> {messages.app.previewNoMedia}</>}
            </p>
          )}
          <View />
        </main>
      </div>
    </StickerPlayback.Provider>
  )
}
