import { canEditCatalog } from '../../dashboard'
import { useI18n } from '../../hooks/app/use-i18n'
import type { useCollectionPages } from '../../hooks/collections/use-collection-pages'
import { useAnalysisState } from '../../hooks/queue/use-analysis-state'
import { Hint } from '../ui/hint'
import { PageHeader } from '../ui/page-header'
import { RetryNotice } from '../ui/retry-notice'
import { Skeleton } from '../ui/skeleton'
import { CollectionCard } from './collection-card'
import { ContextEditor } from './context-editor'
import { NewCollection } from './new-collection'

// Every collection by its photo, then a place for a new one.
export function CollectionShelf({ catalog }: { catalog: ReturnType<typeof useCollectionPages> }) {
  const { messages } = useI18n()
  const m = messages.collections
  const { countsOf } = useAnalysisState()
  const { collections, listed, pageOf, failed } = catalog
  let hint = m.hint
  if (canEditCatalog && listed && collections.length === 0) hint = m.empty
  return (
    <>
      <PageHeader title={m.title}>
        <ContextEditor />
      </PageHeader>
      <div className="flex flex-col gap-4 px-5 pb-5 lg:px-8 lg:pb-8">
        <Hint>{hint}</Hint>
        {failed && <RetryNotice query={failed} />}
        <ul className="grid grid-cols-shelf gap-4 lg:gap-5">
          {!listed && !failed && <Skeleton className="aspect-square" />}
          {collections.map((collection) => (
            <li key={collection.id}>
              <CollectionCard
                collection={collection}
                page={pageOf(collection)}
                counts={countsOf({ type: 'collection', id: collection.id })}
              />
            </li>
          ))}
          {canEditCatalog && (
            <li>
              <NewCollection />
            </li>
          )}
        </ul>
      </div>
    </>
  )
}
