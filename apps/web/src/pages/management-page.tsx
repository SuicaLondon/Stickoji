import { AdminsPanel } from '../components/management/admins'
import { AuditPanel } from '../components/management/audit'
import { KeyPanel } from '../components/management/keys'
import { PageHeader } from '../components/ui/page-header'
import { useAccess } from '../hooks/app/use-access'
import { useI18n } from '../hooks/app/use-i18n'
import { routeHref, useRoute } from '../hooks/app/use-route'

const tabs = ['admins', 'keys', 'audit'] as const

export function ManagementPage() {
  const { account, owner } = useAccess()
  const { messages } = useI18n()
  const { params } = useRoute()
  if (!owner || !account) return null
  const current = tabs.find((tab) => tab === params.get('tab')) ?? 'admins'
  return (
    <div className="flex flex-col">
      <PageHeader title={messages.nav.management} />
      <div className="flex flex-col gap-5 px-5 pb-5 lg:px-8 lg:pb-8">
        <nav
          aria-label={messages.nav.management}
          className="flex gap-4 border-b border-line-strong sm:gap-6"
        >
          {tabs.map((tab) => (
            <a
              key={tab}
              href={routeHref('management', { tab })}
              aria-current={current === tab && 'page'}
              className="inline-flex h-10 items-center border-b-2 border-transparent px-1 font-bold text-muted transition-colors hover:text-ink current:border-cover current:text-cover-deep"
            >
              {messages.management[tab]}
            </a>
          ))}
        </nav>
        {current === 'admins' && <AdminsPanel userId={account.userId} />}
        {current === 'keys' && <KeyPanel />}
        {current === 'audit' && <AuditPanel />}
      </div>
    </div>
  )
}
