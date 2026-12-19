import { Languages } from 'lucide-react'
import { useI18n } from '../../hooks/app/use-i18n'
import { isLocale, type Locale } from '../../utils/i18n/locale'

const names: Record<Locale, string> = { en: 'English', 'zh-TW': '繁體中文' }

// Sits on the red album cover.
export function LanguageSwitch() {
  const { locale, setLocale, messages } = useI18n()
  return (
    <label className="flex items-center gap-1.5 text-small text-on-cover">
      <Languages aria-hidden className="size-4" />
      <span className="sr-only">{messages.app.language}</span>
      <select
        value={locale}
        onChange={(event) => {
          if (isLocale(event.target.value)) setLocale(event.target.value)
        }}
        className="h-8 rounded-full border border-on-cover/40 bg-cover-deep px-2.5 text-small font-semibold text-paper focus-visible:outline-paper"
      >
        {Object.entries(names).map(([value, name]) => (
          <option key={value} value={value} lang={value}>
            {name}
          </option>
        ))}
      </select>
    </label>
  )
}
