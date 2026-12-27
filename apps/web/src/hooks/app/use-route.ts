import { useCallback, useSyncExternalStore } from 'react'
import { canImportTelegram } from '../../dashboard'
import { editsSettled, followAddress } from './use-unsaved'

const allPages = [
  'library',
  'import',
  'collections',
  'characters',
  'queue',
  'search',
  'usage',
  'management',
] as const
export type Page = (typeof allPages)[number]
export const pages = allPages.filter((page) => canImportTelegram || page !== 'import')

type Values = Record<string, string | null>

const isPage = (value: string): value is Page => (pages as readonly string[]).includes(value)

// Hash routes keep the current page and selection across refreshes: #/library?sticker=<id>.
function parse(hash: string) {
  const [path = '', query = ''] = hash.replace(/^#\/?/, '').split('?')
  let page: Page = 'library'
  if (isPage(path)) page = path
  return { page, params: new URLSearchParams(query) }
}

const subscribe = (notify: () => void) => {
  window.addEventListener('hashchange', notify)
  window.addEventListener(editsSettled, notify)
  return () => {
    window.removeEventListener('hashchange', notify)
    window.removeEventListener(editsSettled, notify)
  }
}

// Empty and null values are left out of the link.
export function routeHref(page: Page, values: Values = {}) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(values)) if (value) query.set(key, value)
  const text = query.toString()
  if (text === '') return `#/${page}`
  return `#/${page}?${text}`
}

export function useRoute() {
  const hash = useSyncExternalStore(subscribe, () => followAddress().hash)
  const navigate = useCallback((next: Page, values: Values = {}) => {
    window.location.hash = routeHref(next, values)
  }, [])
  return { ...parse(hash), navigate }
}
