import type { ReactNode } from 'react'
import { useI18n } from '../../hooks/app/use-i18n'
import { useRevisionCompare } from '../../hooks/review/use-revision-compare'
import type { Sticker } from '../../types/api'
import { Button } from '../ui/button'
import { Hint } from '../ui/hint'
import { RetryNotice } from '../ui/retry-notice'
import { SheetDialog } from '../ui/sheet-dialog'
import { Skeleton } from '../ui/skeleton'
import { ReviewLayout } from './review-layout'
import { RevisionFields } from './revision-fields'

// Two published revisions side by side, read-only. Nothing here changes the analysis.
export function RevisionCompare({ sticker, onClose }: { sticker: Sticker; onClose: () => void }) {
  const { messages } = useI18n()
  const compare = useRevisionCompare(sticker)
  let body: ReactNode = <Skeleton className="h-64" />
  if (compare.history.isSuccess) body = <Hint>{messages.review.oneRevision}</Hint>
  if (compare.history.isError) body = <RetryNotice query={compare.history} />
  if (compare.pair) body = <RevisionFields compare={compare} pair={compare.pair} />
  return (
    <SheetDialog
      title={messages.review.compareTitle}
      width="xl"
      onClose={onClose}
      footer={(close) => <Button onClick={close}>{messages.common.close}</Button>}
    >
      <ReviewLayout sticker={sticker}>{body}</ReviewLayout>
    </SheetDialog>
  )
}
