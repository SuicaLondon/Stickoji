import { useI18n } from '../../hooks/app/use-i18n'

// Shown while jobs are queued or running and the queue refreshes every two seconds.
export function LiveIndicator() {
  const { messages } = useI18n()
  return (
    <span className="inline-flex items-center gap-1.5 text-small text-muted">
      <span
        aria-hidden
        className="size-2 animate-pulse rounded-full bg-info motion-reduce:animate-none"
      />
      {messages.queue.live}
    </span>
  )
}
