import { useI18n } from '../../hooks/app/use-i18n'
import { Hint } from '../ui/hint'
import { Panel } from '../ui/panel'
import { Skeleton } from '../ui/skeleton'

// The preview's shape while Telegram answers and the samples download.
export function TelegramPreviewSkeleton() {
  const { messages } = useI18n()
  return (
    <Panel className="flex flex-col gap-4 p-5">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-4 w-24" />
      </div>
      <div className="grid grid-cols-4 gap-2 sm:flex">
        {[0, 1, 2, 3].map((index) => (
          <Skeleton key={index} className="aspect-square rounded-control sm:w-28" />
        ))}
      </div>
      <Hint>{messages.import.telegram.fetching}</Hint>
    </Panel>
  )
}
