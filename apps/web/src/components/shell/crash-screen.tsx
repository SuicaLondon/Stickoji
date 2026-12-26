import { useI18n } from '../../hooks/app/use-i18n'
import { CrashNotice } from './crash-notice'

// Stands in for the whole dashboard, so it can rely on neither the navigation nor an account.
export function CrashScreen() {
  const { messages } = useI18n()
  return (
    <main className="grid min-h-dvh place-items-center px-5 py-8">
      <div className="flex w-full max-w-md flex-col gap-4">
        <h1 className="font-display text-display">{messages.app.name}</h1>
        <CrashNotice />
      </div>
    </main>
  )
}
