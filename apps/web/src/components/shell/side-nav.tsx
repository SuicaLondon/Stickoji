import { LogOut } from 'lucide-react'
import { useAccess } from '../../hooks/app/use-access'
import { useI18n } from '../../hooks/app/use-i18n'
import { pages, routeHref, type Page } from '../../hooks/app/use-route'
import { PlaybackButton } from '../sticker/playback-button'
import { LanguageSwitch } from './language-switch'
import { NavItem } from './nav-item'

const actionClass =
  'flex size-9 shrink-0 items-center justify-center gap-2 rounded-full font-semibold text-on-cover hover:bg-cover-hover focus-visible:outline-paper lg:h-10 lg:w-full lg:justify-start lg:px-3'

// The album cover: a red spine on wide screens, a red top bar with rows of pills below 64rem.
// Each row of pills shares its width evenly, however many pages fit on it.
export function SideNav({
  current,
  badges,
}: {
  current: Page
  badges: Partial<Record<Page, number>>
}) {
  const { account, canOpen } = useAccess()
  const { messages } = useI18n()
  return (
    <header className="flex flex-wrap items-center gap-3 bg-cover p-3 text-paper lg:h-full lg:flex-col lg:flex-nowrap lg:items-stretch lg:gap-6 lg:overflow-y-auto lg:px-4 lg:pt-6 lg:pb-5">
      <a
        href={routeHref('library')}
        className="mr-auto flex items-center gap-2 rounded-control font-display text-heading focus-visible:outline-paper lg:mx-2"
      >
        <img src="/art/sticko.png" alt="" className="size-10 sticker-float" />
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
      <div className="lg:px-2">
        <LanguageSwitch />
      </div>
    </header>
  )
}
