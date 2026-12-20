import { ChevronDown, Languages } from 'lucide-react'
import { useI18n } from '../../hooks/app/use-i18n'
import { isLocale, type Locale } from '../../utils/i18n/locale'

const names: Record<Locale, string> = { en: 'English', 'zh-TW': '繁體中文' }

// Sits on the red album cover.
export function LanguageSwitch() {
  const { locale, setLocale, messages } = useI18n()
  return (
    <label className="relative flex shrink-0 items-center text-on-cover">
      <Languages
        aria-hidden
        className="pointer-events-none absolute left-3 hidden size-4 sm:block"
      />
      <span className="sr-only">{messages.app.language}</span>
      <select
        value={locale}
        onChange={(event) => {
          if (isLocale(event.target.value)) setLocale(event.target.value)
        }}
        className="h-9 w-full cursor-pointer appearance-none rounded-full bg-cover-deep pr-8 pl-3 text-small font-semibold text-paper ring-1 ring-on-cover/40 ring-inset hover:bg-cover-hover focus-visible:outline-paper sm:pl-9 lg:h-10 lg:text-body"
      >
        {Object.entries(names).map(([value, name]) => (
          <option key={value} value={value} lang={value}>
            {name}
          </option>
        ))}
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute right-3 size-4" />
    </label>
  )
}
