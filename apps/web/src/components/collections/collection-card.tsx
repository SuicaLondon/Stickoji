import { useHoverFocus } from '../../hooks/app/use-hover-focus'
import { routeHref } from '../../hooks/app/use-route'
import type { Collection } from '../../types/api'
import type { CollectionPage } from '../../utils/collections/collection-pages'
import type { AnalysisCounts } from '../../utils/queue/analysis-counts'
import { CollectionCover } from './collection-cover'
import { CollectionFacts } from './collection-facts'

// One collection on the shelf: its photo, its name and what it holds. The whole card opens it.
// The name shows as soon as it is known, so a collection opens even if its contents fail to load.
export function CollectionCard({
  collection,
  page,
  counts,
}: {
  collection: Collection
  page: CollectionPage | undefined
  counts: AnalysisCounts | undefined
}) {
  const { active, bind } = useHoverFocus()
  return (
    <a
      href={routeHref('collections', { collection: collection.id })}
      className="group flex h-full flex-col rounded-panel bg-paper p-2 shadow-page transition-shadow duration-150 hover:shadow-float"
      {...bind}
    >
      <CollectionCover page={page} size="card" animate={active} />
      <span className="flex flex-col gap-1 px-2 pt-3 pb-2">
        <h2 className="line-clamp-2 font-display text-heading break-words">{collection.name}</h2>
        {page && <CollectionFacts page={page} counts={counts} />}
      </span>
    </a>
  )
}
