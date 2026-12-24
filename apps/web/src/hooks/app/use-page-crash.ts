import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useEffect, useState, type MouseEvent } from 'react'
import { keys } from '../../api/query-keys'
import { routeHref, useRoute, type Page } from './use-route'

// The page would fail again on the same data. Resetting the session would close the dashboard.
function discardData(client: QueryClient) {
  void client.resetQueries({ predicate: ({ queryKey }) => queryKey[0] !== keys.session[0] })
}

// Remembers the address where the page on screen failed to render. Another address, or a navigation
// link to the same one, tries again.
export function usePageCrash(page: Page) {
  const { params } = useRoute()
  const client = useQueryClient()
  const [failing, setFailing] = useState<Page>()
  const [failedAt, setFailedAt] = useState<string>()
  const address = routeHref(page, Object.fromEntries(params))
  // A page can follow a new address, and fail there, before this hook has seen it. So the failure
  // gets its address in the next render, unless that address has opened another page.
  if (failing !== undefined) {
    setFailing(undefined)
    if (failing === page) setFailedAt(address)
  } else if (failedAt !== undefined && failedAt !== address) setFailedAt(undefined)
  const failed = failedAt === address

  // By the time an effect runs, the failed page has stopped reading. Before, it would only load
  // the same data again.
  useEffect(() => {
    if (failed) discardData(client)
  }, [client, failed])

  function retry(event: MouseEvent) {
    const link = (event.target as Element).closest('a')
    if (!failed || !link) return
    // The navigation reads stickers and jobs, so it may have fetched the bad data again.
    discardData(client)
    // A link to the open address changes nothing by itself.
    if (link.hash === address) setFailedAt(undefined)
  }

  return { failed, fail: () => setFailing(page), retry }
}
