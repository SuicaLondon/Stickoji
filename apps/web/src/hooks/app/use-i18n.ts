import { createContext, useContext } from 'react'
import type { Messages } from '../../locales/en'
import type { Locale } from '../../utils/i18n/locale'

export type I18n = {
  locale: Locale
  messages: Messages
  setLocale: (locale: Locale) => void
  t: (template: string, values?: Record<string, string | number>) => string
}

export const I18nContext = createContext<I18n | null>(null)

export function useI18n() {
  const value = useContext(I18nContext)
  if (!value) throw new Error('useI18n must be used inside I18nProvider.')
  return value
}
