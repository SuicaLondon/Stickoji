import { ChevronLeft } from 'lucide-react'
import { useEffect, type RefObject } from 'react'
import { canEditCatalog } from '../../dashboard'
import { useI18n } from '../../hooks/app/use-i18n'
import { routeHref } from '../../hooks/app/use-route'
import type { Collection } from '../../types/api'
import type { CollectionPage } from '../../utils/collections/collection-pages'
import type { AnalysisCounts } from '../../utils/queue/analysis-counts'
import { StartAnalysis } from '../queue/start-analysis'
import { ButtonLink } from '../ui/button-link'
import { AddStickers } from './add-stickers'
import { CollectionCover } from './collection-cover'
import { CollectionFacts } from './collection-facts'
import { ContextEditor } from './context-editor'

// The top of a collection's page: its photo, name and contents, then what can be done with the
// whole collection. The link that opened the page is gone, so focus moves to its name. A page
// loaded straight from its address leaves focus alone, since nobody has used it yet.
export function AlbumHeader({
  collection,
  page,
  counts,
  headingRef,
}: {
  collection: Collection
  page: CollectionPage | undefined
  counts: AnalysisCounts | undefined
  headingRef: RefObject<HTMLHeadingElement | null>
}) {
  const { messages } = useI18n()
  useEffect(() => {
    if (navigator.userActivation.hasBeenActive) headingRef.current?.focus()
  }, [headingRef])
  return (
    <header className="flex flex-col items-start gap-2">
      <ButtonLink href={routeHref('collections')} variant="ghost" size="sm" className="-ml-2 pl-2">
        <ChevronLeft aria-hidden className="size-4" />
        {messages.collections.back}
      </ButtonLink>
      <div className="flex w-full flex-wrap items-center gap-x-5 gap-y-4">
        <div className="flex min-w-0 flex-1 basis-80 items-center gap-4 sm:gap-5">
          <span className="rounded-panel bg-paper p-2 shadow-page">
            <CollectionCover page={page} size="page" />
          </span>
          <div className="flex min-w-0 flex-col gap-1.5">
            <h1
              ref={headingRef}
              tabIndex={-1}
              className="max-w-full self-start rounded-control font-display text-display text-balance break-words outline-offset-4"
            >
              {collection.name}
            </h1>
            {page && <CollectionFacts page={page} counts={counts} />}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 max-sm:w-full max-sm:*:grow">
          <StartAnalysis
            size="md"
            scope={{ type: 'collection', id: collection.id }}
            name={collection.name}
            counts={counts}
          />
          <ContextEditor collectionId={collection.id} />
          {canEditCatalog && <AddStickers collection={collection} />}
        </div>
      </div>
    </header>
  )
}
