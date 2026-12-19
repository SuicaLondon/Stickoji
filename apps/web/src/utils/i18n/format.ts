import type { Locale } from './locale'

const isUnknown = (value: number | null | undefined): value is null | undefined =>
  value === null || value === undefined

// Sub-cent amounts keep six digits so a microdollar charge never reads as $0.00.
function fractionDigits(dollars: number) {
  if (dollars !== 0 && Math.abs(dollars) < 0.01) return 6
  return 2
}

// Costs arrive in integer microdollars. Null always means unknown, never zero.
export function formatMicros(micros: number | null | undefined, locale: Locale, unknown: string) {
  if (isUnknown(micros)) return unknown
  const dollars = micros / 1_000_000
  const digits = fractionDigits(dollars)
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(dollars)
}

export function formatNumber(value: number | null | undefined, locale: Locale, unknown: string) {
  if (isUnknown(value)) return unknown
  return new Intl.NumberFormat(locale).format(value)
}

export function formatMs(ms: number | null | undefined, locale: Locale, unknown: string) {
  if (isUnknown(ms)) return unknown
  const rounded = Math.round(ms)
  if (rounded < 1000) return `${formatNumber(rounded, locale, unknown)} ms`
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(rounded / 1000)} s`
}

export const formatList = (items: string[], locale: Locale) =>
  new Intl.ListFormat(locale, { type: 'conjunction' }).format(items)

export function formatDate(iso: string, locale: Locale) {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(iso),
  )
}

export function formatShortDate(iso: string, locale: Locale) {
  return new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso))
}

// Provider billing lists requests in UTC, so held charges name their time the same way.
export function formatUtcDate(iso: string, locale: Locale) {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'long',
    timeZone: 'UTC',
  }).format(new Date(iso))
}
