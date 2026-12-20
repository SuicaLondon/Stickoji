import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { I18nContext } from '../../hooks/app/use-i18n'
import { en } from '../../locales/en'
import { zhTW } from '../../locales/zh-TW'
import { detectLocale, interpolate, isLocale, type Locale } from '../../utils/i18n/locale'

const resources = { en, 'zh-TW': zhTW }
const storageKey = 'stickoji.locale'

// A manual choice is a per-browser convenience; without one the browser languages decide.
function initialLocale(): Locale {
  try {
    const saved =
      window.localStorage.getItem(storageKey) ?? window.localStorage.getItem('sticko.locale')
    if (isLocale(saved)) return saved
  } catch {
    // Storage can be unavailable; fall back to browser preferences.
  }
  return detectLocale(navigator.languages ?? [navigator.language])
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState(initialLocale)
  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])
  const value = useMemo(
    () => ({
      locale,
      messages: resources[locale],
      t: interpolate,
      setLocale(next: Locale) {
        setLocaleState(next)
        try {
          window.localStorage.setItem(storageKey, next)
        } catch {
          // The choice still applies for this session.
        }
      },
    }),
    [locale],
  )
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}
