import { useErrorMessage } from '../../hooks/app/use-error-message'
import { useI18n } from '../../hooks/app/use-i18n'
import { useFollowSet, useSetMembership } from '../../hooks/collections/use-collections'
import type { CollectionPage } from '../../utils/collections/collection-pages'
import { Hint } from '../ui/hint'
import { Notice } from '../ui/notice'
import { PickerGroup } from './picker-group'

// The library by sticker set, as the collection sees it. Each change goes through the
// collection's own follow and membership operations, which refresh the collection and its scope,
// so the picker and the collection behind it update as soon as it succeeds.
export function PickerContent({ page }: { page: CollectionPage }) {
  const { messages } = useI18n()
  const errorMessage = useErrorMessage()
  const m = messages.collections
  const { collection, groups } = page
  const follow = useFollowSet(collection.id)
  const membership = useSetMembership(collection.id)
  const actionError = follow.error ?? membership.error
  return (
    <>
      <Hint>{m.pickerHint}</Hint>
      {actionError && <Notice tone="danger">{errorMessage(actionError)}</Notice>}
      {groups.length === 0 && (
        <Hint tone="faint" className="py-4">
          {messages.library.emptyBody}
        </Hint>
      )}
      <div className="flex flex-col divide-y divide-line">
        {groups.map((group) => (
          <PickerGroup
            key={group.key}
            group={group}
            follow={follow}
            membership={membership}
            startOpen={groups.length === 1}
          />
        ))}
      </div>
    </>
  )
}
