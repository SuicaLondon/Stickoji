import { useQuery } from '@tanstack/react-query'
import { get, post } from '../../api/client'
import { keys } from '../../api/query-keys'
import type { PostBody } from '../../types/api'
import { useAction } from '../app/use-action'

export const useUsage = () => useQuery({ queryKey: keys.usage, queryFn: () => get('/usage') })

export const useSettings = () =>
  useQuery({ queryKey: keys.settings, queryFn: () => get('/settings') })

export const useSaveSettings = () =>
  useAction((input: PostBody<'/settings'>) => post('/settings', input), [keys.settings, keys.jobs])

// `onRecorded` runs before the usage list refreshes, so the page can keep the settled charge in
// place with its next step instead of letting it vanish.
export const useReconcileCharge = (id: string, onRecorded: (cost: number) => void) =>
  useAction(
    async (cost: number) => {
      const result = await post('/usage/reconcile', { id, cost })
      onRecorded(cost)
      return result
    },
    [keys.usage, keys.jobs, keys.openAIKeys],
  )
