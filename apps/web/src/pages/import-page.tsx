import { TelegramImport } from '../components/import/telegram-import'
import { PageHeader } from '../components/ui/page-header'
import { useI18n } from '../hooks/app/use-i18n'

export function ImportPage() {
  const { messages } = useI18n()
  return (
    <div className="flex flex-col">
      <PageHeader title={messages.import.title} />
      <div className="flex w-full max-w-3xl flex-col gap-4 px-5 pb-5 lg:px-8 lg:pb-8">
        <TelegramImport />
      </div>
    </div>
  )
}
