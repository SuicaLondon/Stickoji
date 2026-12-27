import { useQuery } from '@tanstack/react-query'
import { useCallback } from 'react'
import { charactersQuery } from '../characters/use-characters'
import { collectionsQuery } from '../collections/use-collections'
import { useI18n } from './use-i18n'
import { useRoute, type Page } from './use-route'

const useNameOf = (id: string | null) =>
  useCallback(
    (items: { id: string; name: string }[]) => items.find((item) => item.id === id)?.name,
    [id],
  )

// The browser tab's title: the page's name in the navigation, or the name of the collection or
// character it shows. The disabled queries send no requests. They follow the lists the pages load.
export function usePageTitle(page: Page) {
  const { messages } = useI18n()
  const { params } = useRoute()
  const collection = useQuery({
    ...collectionsQuery,
    enabled: false,
    select: useNameOf(params.get('collection')),
  }).data
  const character = useQuery({
    ...charactersQuery,
    enabled: false,
    select: useNameOf(params.get('character')),
  }).data
  let name: string | undefined
  if (page === 'collections') name = collection
  if (page === 'characters') name = character
  return `${name ?? messages.nav[page]} · ${messages.app.name}`
}
