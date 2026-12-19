import { Notice } from '../components/ui/notice'
import { PageHeader } from '../components/ui/page-header'
import { HeldCharges } from '../components/usage/held-charges'
import { SettingsForm } from '../components/usage/settings-form'
import { UsageReport } from '../components/usage/usage-report'
import { useErrorMessage } from '../hooks/app/use-error-message'
import { useI18n } from '../hooks/app/use-i18n'
import { useSettings, useUsage } from '../hooks/usage/use-usage'

export function UsagePage() {
  const { messages } = useI18n()
  const errorMessage = useErrorMessage()
  const m = messages.usage
  const settings = useSettings()
  const usage = useUsage()
  return (
    <div className="flex flex-col">
      <PageHeader title={m.title} />
      <div className="flex flex-col gap-5 px-5 pb-5 lg:px-8 lg:pb-8">
        {usage.isError && <Notice tone="danger">{errorMessage(usage.error)}</Notice>}
        <HeldCharges charges={usage.data?.held} />
        <Notice>{m.billingNote}</Notice>
        {settings.isError && <Notice tone="danger">{errorMessage(settings.error)}</Notice>}
        {settings.data && <SettingsForm current={settings.data} />}
        {usage.data && <UsageReport usage={usage.data} />}
      </div>
    </div>
  )
}
