import { useI18n } from '../../hooks/app/use-i18n'
import { useCollectionPages } from '../../hooks/collections/use-collection-pages'
import type { Collection } from '../../types/api'
import { Button } from '../ui/button'
import { Notice } from '../ui/notice'
import { RetryNotice } from '../ui/retry-notice'
import { SheetDialog } from '../ui/sheet-dialog'
import { PickerContent } from './picker-content'

// Adds stickers to the collection from the whole library. Every change applies at once, so the
// collection's size stays in sight and Done only closes the picker.
export function StickerPicker({
  collection,
  onClose,
}: {
  collection: Collection
  onClose: () => void
}) {
  const { messages, t } = useI18n()
  const m = messages.collections
  const { pageOf, failed } = useCollectionPages()
  const page = pageOf(collection)
  let status: string | undefined
  if (page) status = t(m.pickerCount, { count: page.stickers })
  return (
    <SheetDialog
      title={t(m.pickerTitle, { name: collection.name })}
      status={status}
      onClose={onClose}
      footer={(close) => (
        <Button variant="primary" onClick={close}>
          {m.done}
        </Button>
      )}
    >
      {failed && <RetryNotice query={failed} />}
      {!failed && page === undefined && <Notice>{messages.common.loading}</Notice>}
      {!failed && page && <PickerContent page={page} />}
    </SheetDialog>
  )
}
