export const locales = ['en', 'zh-TW'] as const
export type Locale = (typeof locales)[number]

const traditionalChinese = new Set(['zh-tw', 'zh-hk', 'zh-mo'])

// Traditional Chinese covers Taiwan, Hong Kong, Macau and explicit Hant tags.
// Simplified Chinese and every other language fall back to English.
export function detectLocale(preferences: readonly string[]): Locale {
  for (const tag of preferences) {
    const lower = tag.toLowerCase()
    if (traditionalChinese.has(lower) || lower.startsWith('zh-hant')) return 'zh-TW'
    if (lower === 'en' || lower.startsWith('en-')) return 'en'
  }
  return 'en'
}

export const isLocale = (value: string | null): value is Locale =>
  (locales as readonly (string | null)[]).includes(value)

// "one|other" templates pick a form by values.count. Languages without plurals use one form.
function pluralForm(template: string, count: string | number | undefined) {
  const [one, other] = template.split('|')
  if (other === undefined) return template
  if (count === 1) return one
  return other
}

export function interpolate(template: string, values: Record<string, string | number> = {}) {
  return pluralForm(template, values.count).replace(/\{(\w+)\}/g, (match, key: string) => {
    if (key in values) return String(values[key])
    return match
  })
}
