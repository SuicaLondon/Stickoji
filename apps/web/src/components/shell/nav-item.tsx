import {
  BookImage,
  BookUser,
  Gauge,
  ImagePlus,
  Layers,
  ListTodo,
  Search,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react'
import { useI18n } from '../../hooks/app/use-i18n'
import { routeHref, type Page } from '../../hooks/app/use-route'
import { cn } from '../../utils/shared/cn'

const icons: Record<Page, LucideIcon> = {
  library: BookImage,
  import: ImagePlus,
  collections: Layers,
  characters: BookUser,
  queue: ListTodo,
  search: Search,
  usage: Gauge,
  management: ShieldCheck,
}

// A pill on the red cover. The current page's pill is cream, the color of the page it opens.
// Short labels alone fit the phone and tablet bar; the side spine has room for icons and full
// names.
export function NavItem({
  page,
  current,
  badge,
  compact,
}: {
  page: Page
  current: boolean
  badge: number
  compact: boolean
}) {
  const { messages } = useI18n()
  const Icon = icons[page]
  return (
    <a
      href={routeHref(page)}
      aria-current={current && 'page'}
      className={cn(
        'group flex h-9 grow basis-0 items-center justify-center gap-2 rounded-full px-3 text-body font-semibold whitespace-nowrap text-on-cover transition-colors duration-150 not-current:hover:bg-cover-hover focus-visible:outline-paper lg:h-10 lg:flex-none lg:justify-start current:bg-canvas current:text-cover-deep current:shadow-page',
        compact && 'max-lg:gap-1 max-lg:px-1 max-lg:text-small max-md:basis-1/5',
      )}
    >
      <Icon aria-hidden className="size-4 shrink-0 max-lg:hidden" />
      <span className="lg:hidden">{messages.navShort[page]}</span>
      <span className="max-lg:hidden">{messages.nav[page]}</span>
      {badge > 0 && (
        <span className="min-w-5 rounded-full bg-cover-deep px-1.5 text-center text-data font-bold text-on-cover group-current:bg-cover-soft group-current:text-cover-deep lg:ml-auto">
          {badge}
        </span>
      )}
    </a>
  )
}
