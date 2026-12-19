import { useId } from 'react'
import { useErrorMessage } from '../../hooks/app/use-error-message'
import { useI18n } from '../../hooks/app/use-i18n'
import { routeHref } from '../../hooks/app/use-route'
import { useCollectionFollow, useCollections } from '../../hooks/collections/use-collections'
import { Hint } from '../ui/hint'
import { Notice } from '../ui/notice'
import { RetryNotice } from '../ui/retry-notice'
import { ToggleChip } from '../ui/toggle-chip'

// Any collection can follow or unfollow one set from here, as it can from the collection's own
// page. A chip is pressed while its collection follows the set. While one change is saved, every
// chip waits, so changes apply one at a time.
export function SetFollowChips({ setId }: { setId: string }) {
  const { messages } = useI18n()
  const errorMessage = useErrorMessage()
  const m = messages.import.telegram
  const id = useId()
  const collections = useCollections()
  const follow = useCollectionFollow(setId)
  if (collections.isError) return <RetryNotice query={collections} />
  const list = collections.data ?? []
  return (
    <div role="group" aria-labelledby={id} className="flex w-full flex-col gap-2">
      <h3 id={id} className="font-display text-title">
        {m.addTitle}
      </h3>
      <Hint>{m.addHint}</Hint>
      {collections.isSuccess && list.length === 0 && (
        <p className="text-small text-muted">
          {m.noCollections}{' '}
          <a className="font-bold text-cover-deep underline" href={routeHref('collections')}>
            {m.createCollection}
          </a>
        </p>
      )}
      <div className="flex flex-wrap gap-1.5">
        {list.map((collection) => {
          const followed = collection.sets.includes(setId)
          return (
            <ToggleChip
              key={collection.id}
              pressed={followed}
              busy={follow.isPending && follow.variables.collectionId === collection.id}
              disabled={follow.isPending}
              onClick={() => follow.mutate({ collectionId: collection.id, follow: !followed })}
            >
              {collection.name}
            </ToggleChip>
          )
        })}
      </div>
      {follow.isError && <Notice tone="danger">{errorMessage(follow.error)}</Notice>}
    </div>
  )
}
