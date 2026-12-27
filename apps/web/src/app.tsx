import { useCallback, useMemo, useState, type ComponentType } from 'react'
import {
  canEditCatalog,
  hostedDashboard,
  hostedStickerAnalysis,
  stickerMediaEnabled,
} from './dashboard'
import { useAccess } from './hooks/app/use-access'
import { useI18n } from './hooks/app/use-i18n'
import { CrashScreen } from './components/shell/crash-screen'
import { CrashedPage } from './components/shell/crashed-page'
import { ErrorBoundary } from './components/shell/error-boundary'
import { LeaveGuard } from './components/shell/leave-guard'
import { SessionGate } from './components/shell/session-gate'
import { SideNav } from './components/shell/side-nav'
import { StickerPlayback } from './components/sticker/sticker-art'
import { drawerQuery, useMediaQuery } from './hooks/app/use-media-query'
import { usePageCrash } from './hooks/app/use-page-crash'
import { usePageTitle } from './hooks/app/use-page-title'
import { useRoute, type Page } from './hooks/app/use-route'
import { useJobs, useQueueSync } from './hooks/queue/use-jobs'
import { useStickerFact, useStickers } from './hooks/sticker/use-stickers'
import { CharactersPage } from './pages/characters-page'
import { CollectionsPage } from './pages/collections-page'
import { ImportPage } from './pages/import-page'
import { LibraryPage } from './pages/library-page'
import { ManagementPage } from './pages/management-page'
import { QueuePage } from './pages/queue-page'
import { SearchPage } from './pages/search-page'
import { UsagePage } from './pages/usage-page'
import type { Sticker } from './types/api'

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

const anyMoving = (stickers: Sticker[]) => stickers.some((item) => item.moving)

export function App() {
  return (
    <ErrorBoundary fallback={<CrashScreen />}>
      <SessionGate>
        <LeaveGuard>
          <Dashboard />
        </LeaveGuard>
      </SessionGate>
    </ErrorBoundary>
  )
}

function Dashboard() {
  const { canOpen } = useAccess()
  const { messages } = useI18n()
  const { page: requested, params } = useRoute()
  let page = requested
  if (!canOpen(page)) page = 'library'
  const title = usePageTitle(page)
  const reduceMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
  const [playbackOverride, setPlaybackOverride] = useState<boolean>()
  // The shell reads single facts, so a progress update renders the page only if it reads jobs.
  // The navigation reads its own badge counts for the same reason.
  const moving = useStickerFact(anyMoving)
  const album = page === 'library' || page === 'collections'
  const hasMotion = album && stickerMediaEnabled && moving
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
  const selectedExists = useStickerFact(
    useCallback(
      (stickers: Sticker[]) => stickers.some(({ id }) => id === selectedId),
      [selectedId],
    ),
  )
  const drawerOpen =
    useMediaQuery(drawerQuery) && page === 'library' && selectedId !== null && selectedExists
  const View = views[page]
  const crash = usePageCrash(page)
  return (
    <StickerPlayback.Provider value={playback}>
      {/* Removed together with the dashboard, so the sign-in screen has index.html's own title. */}
      <title>{title}</title>
      <div className="flex h-screen flex-col lg:grid lg:grid-cols-shell">
        <div inert={drawerOpen && !crash.failed} onClick={crash.retry} className="lg:min-h-0">
          <SideNav current={page} />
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
          {crash.failed && <CrashedPage title={messages.nav[page]} />}
          {!crash.failed && (
            <ErrorBoundary onError={crash.fail}>
              <View />
            </ErrorBoundary>
          )}
        </main>
      </div>
      <QueueSync />
    </StickerPlayback.Provider>
  )
}

// Follows analysis progress for the whole dashboard. It renders nothing, so each update renders
// only the components that read the jobs or stickers it refreshed.
function QueueSync() {
  useQueueSync(useJobs().data, useStickers().data)
  return null
}
