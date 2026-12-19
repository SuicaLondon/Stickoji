import { LogOut } from 'lucide-react'
import type { Owner } from './session-gate'
import { useI18n } from '../../hooks/app/use-i18n'
import { pages, routeHref, type Page } from '../../hooks/app/use-route'
import { LanguageSwitch } from './language-switch'
import { NavItem } from './nav-item'

// The album cover: a red spine on wide screens, a red top bar with rows of pills below 64rem.
// Each row of pills shares its width evenly, however many pages fit on it.
export function SideNav({
  owner,
  current,
  badges,
}: {
  owner?: Owner
  current: Page
  badges: Partial<Record<Page, number>>
}) {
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
        {pages
          .filter((page) => page !== 'management' || owner)
          .map((page) => (
            <NavItem
              compact={Boolean(owner)}
              key={page}
              page={page}
              current={page === current}
              badge={badges[page] ?? 0}
            />
          ))}
      </nav>
      {owner && (
        <div className="max-lg:order-1">
          <button
            type="button"
            aria-label={messages.management.signOut}
            title={messages.management.signOut}
            disabled={owner.signingOut}
            onClick={() => void owner.signOut()}
            className="flex size-9 items-center justify-center gap-2 rounded-full font-semibold text-on-cover hover:bg-cover-hover focus-visible:outline-paper lg:h-10 lg:w-full lg:justify-start lg:px-3"
          >
            <LogOut aria-hidden className="size-4" />
            <span className="max-lg:hidden">{messages.management.signOut}</span>
          </button>
          {owner.failed && (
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
