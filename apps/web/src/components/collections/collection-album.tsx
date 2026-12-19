import { Layers } from 'lucide-react'
import { useRef } from 'react'
import { canEditCatalog } from '../../dashboard'
import { useErrorMessage } from '../../hooks/app/use-error-message'
import { useI18n } from '../../hooks/app/use-i18n'
import type { useCollectionPages } from '../../hooks/collections/use-collection-pages'
import { useFollowSet, useSetMembership } from '../../hooks/collections/use-collections'
import { useAnalysisState } from '../../hooks/queue/use-analysis-state'
import type { Collection } from '../../types/api'
import { CollectionCharacters } from '../characters/collection-characters'
import { EmptyState } from '../ui/empty-state'
import { Hint } from '../ui/hint'
import { Notice } from '../ui/notice'
import { RetryNotice } from '../ui/retry-notice'
import { Skeleton } from '../ui/skeleton'
import { AlbumHeader } from './album-header'
import { MemberGroup } from './member-group'

// One collection's page: its own sticker sets, each with its stickers. Add stickers brings in
// more from the library. Nothing can be changed while part of the catalog fails to load.
export function CollectionAlbum({
  collection,
  catalog,
}: {
  collection: Collection
  catalog: ReturnType<typeof useCollectionPages>
}) {
  const { messages } = useI18n()
  const errorMessage = useErrorMessage()
  const m = messages.collections
  const heading = useRef<HTMLHeadingElement>(null)
  const analysis = useAnalysisState()
  const follow = useFollowSet(collection.id)
  const membership = useSetMembership(collection.id)
  const { failed } = catalog
  let page = catalog.pageOf(collection)
  if (failed) page = undefined
  const groups = page?.groups.filter((group) => group.listed)
  const actionError = follow.error ?? membership.error
  return (
    <div className="flex flex-col gap-4 px-5 py-5 lg:px-8 lg:pb-8">
      <AlbumHeader
        collection={collection}
        page={page}
        counts={analysis.countsOf({ type: 'collection', id: collection.id })}
        headingRef={heading}
      />
      {failed && <RetryNotice query={failed} />}
      {!failed && groups === undefined && <Skeleton className="h-40 rounded-panel" />}
      {actionError && <Notice tone="danger">{errorMessage(actionError)}</Notice>}
      <CollectionCharacters collection={collection} />
      {groups?.length === 0 && (
        <EmptyState icon={Layers} title={m.noMembers}>
          {canEditCatalog && m.noMembersHint}
        </EmptyState>
      )}
      {groups !== undefined && groups.length > 0 && <Hint>{m.pageHint}</Hint>}
      {groups?.map((group) => (
        <MemberGroup
          key={group.key}
          group={group}
          follow={follow}
          membership={membership}
          analysis={analysis}
          onEmptied={() => heading.current?.focus({ preventScroll: true })}
        />
      ))}
    </div>
  )
}
