import { hostedDashboard } from '../../dashboard'
import { useI18n } from '../../hooks/app/use-i18n'
import { routeHref } from '../../hooks/app/use-route'
import type { Job } from '../../types/api'
import { Notice } from '../ui/notice'

export function QueueBanners({ jobs, owner }: { jobs: Job[]; owner: boolean }) {
  const { messages, t } = useI18n()
  const m = messages.queue
  const paused = jobs.filter((job) => job.state === 'paused')
  const missingKey = paused.filter((job) => job.error === 'No usable OpenAI key.').length
  const budget = paused.length - missingKey
  let budgetMessage = m.pausedBanner
  if (hostedDashboard) budgetMessage = m.hostedPausedBanner
  const held = jobs.filter((job) => job.state === 'held').length

  return (
    <>
      {missingKey > 0 && owner && (
        <Notice
          tone="warn"
          action={
            <a className="font-medium underline" href={routeHref('management', { tab: 'keys' })}>
              {messages.management.keys}
            </a>
          }
        >
          {t(m.keyBanner, { count: missingKey })}
        </Notice>
      )}
      {missingKey > 0 && !owner && (
        <Notice tone="warn">{t(m.keyLocal, { count: missingKey })}</Notice>
      )}
      {budget > 0 && (
        <Notice
          tone="warn"
          action={
            <a className="font-medium underline" href={routeHref('usage')}>
              {m.openSettings}
            </a>
          }
        >
          {t(budgetMessage, { count: budget })}
        </Notice>
      )}
      {held > 0 && (
        <Notice
          tone="warn"
          action={
            <a className="font-medium underline" href={routeHref('usage')}>
              {m.openHeld}
            </a>
          }
        >
          {t(m.heldBanner, { count: held })}
        </Notice>
      )}
    </>
  )
}
