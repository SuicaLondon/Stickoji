import { LogOut } from 'lucide-react'
import { useAccess } from '../../hooks/app/use-access'
import { useI18n } from '../../hooks/app/use-i18n'
import { pages, routeHref, type Page } from '../../hooks/app/use-route'
import { useJobFact } from '../../hooks/queue/use-jobs'
import { useStickerFact } from '../../hooks/sticker/use-stickers'
import type { Job, Sticker } from '../../types/api'
import { isOpen } from '../../utils/queue/jobs'
import { PlaybackButton } from '../sticker/playback-button'
import { LanguageSwitch } from './language-switch'
import { NavItem } from './nav-item'

const actionClass =
  'flex size-9 shrink-0 items-center justify-center gap-2 rounded-full font-semibold text-on-cover hover:bg-cover-hover focus-visible:outline-paper lg:h-10 lg:w-full lg:justify-start lg:px-3'

const countStickers = (stickers: Sticker[]) => stickers.length
const countOpen = (jobs: Job[]) => jobs.filter(isOpen).length

// The album cover: a red spine on wide screens, a red top bar with rows of pills below 64rem.
// Each row of pills shares its width evenly, however many pages fit on it. The badges read only
// their counts, so analysis progress renders the navigation when a count changes and nothing else.
export function SideNav({ current }: { current: Page }) {
  const { account, canOpen } = useAccess()
  const { messages } = useI18n()
  const badges: Partial<Record<Page, number>> = {
    library: useStickerFact(countStickers),
    queue: useJobFact(countOpen),
  }
  return (
    <header className="flex flex-wrap items-center gap-1.5 bg-cover p-3 text-paper sm:gap-3 lg:h-full lg:flex-col lg:flex-nowrap lg:items-stretch lg:gap-6 lg:overflow-y-auto lg:px-4 lg:pt-6 lg:pb-5">
      <a
        href={routeHref('library')}
        className="mr-auto flex items-center gap-1 rounded-control font-display text-heading focus-visible:outline-paper sm:gap-2 lg:mx-2"
      >
        <img src="/art/stickoji.png" alt="" className="size-8 sticker-float sm:size-10" />
        {messages.app.name}
      </a>
      <nav
        aria-label={messages.app.mainNav}
        className="flex min-w-0 flex-wrap gap-1 max-lg:order-last max-lg:w-full lg:shrink-0 lg:grow lg:flex-col lg:flex-nowrap"
      >
        {pages.filter(canOpen).map((page) => (
          <NavItem
            compact={Boolean(account)}
            key={page}
            page={page}
            current={page === current}
            badge={badges[page] ?? 0}
          />
        ))}
      </nav>
      <PlaybackButton navClassName={actionClass} />
      {account && (
        <div className="max-lg:order-1">
          <button
            type="button"
            aria-label={messages.management.signOut}
            title={messages.management.signOut}
            disabled={account.signingOut}
            onClick={() => void account.signOut()}
            className={actionClass}
          >
            <LogOut aria-hidden className="size-4" />
            <span className="max-lg:hidden">{messages.management.signOut}</span>
          </button>
          {account.failed && (
            <p role="alert" className="px-3 text-small">
              {messages.management.logoutFailed}
            </p>
          )}
        </div>
      )}
      <LanguageSwitch />
    </header>
  )
}
