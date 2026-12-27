import { useMutationState, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query'
import { useCallback, useEffect, useRef } from 'react'
import { jobEventsUrl, post } from '../../api/client'
import { keys } from '../../api/query-keys'
import { jobsQuery, type Snapshot } from '../../api/sync'
import { hostedDashboard, hostedStickerAnalysis } from '../../dashboard'
import type { Job, RetryRequest, Sticker } from '../../types/api'
import { hasPendingJobs, latestJobs, sameIds } from '../../utils/queue/jobs'
import { pendingDeadlines } from '../../utils/queue/hosted-progress'
import { useAction } from '../app/use-action'

export function useJobs() {
  return useQuery({
    ...jobsQuery,
    // Keep progress moving through a temporary stream disconnect.
    refetchInterval: (query) => {
      if (!hostedDashboard && hasPendingJobs(query.state.data?.items)) return 2000
      return false
    },
  })
}

// Select just the queue data a component needs. Pass a stable `select`.
export const useJobSelection = <T>(select: (jobs: Job[]) => T) =>
  useQuery({
    ...jobsQuery,
    select: useCallback(({ items }: Snapshot<Job>) => select(items), [select]),
  })

export const useJobFact = <T>(select: (jobs: Job[]) => T) => useJobSelection(select).data

// The newest job of each given sticker, in the given order. It waits for a job list fetched
// after the caller mounted, so a receipt never shows the states from before its import.
export function useStickerJobs(ids: readonly string[]) {
  const jobs = useJobs()
  if (!jobs.isSuccess || !jobs.isFetchedAfterMount) return undefined
  const latest = latestJobs(jobs.data)
  return ids.flatMap((id) => latest.get(id) ?? [])
}

// What a job offers next also depends on its sticker's Telegram file, which an import can move. That
// read can take long, so nothing waits for it.
function useRetry<Input, Output>(run: (input: Input) => Promise<Output>, mutationKey?: QueryKey) {
  const client = useQueryClient()
  return useAction(
    (input: Input) =>
      run(input).finally(() => void client.invalidateQueries({ queryKey: keys.stickers })),
    [keys.jobs, keys.usage],
    mutationKey,
  )
}

export const useRetryBatch = () => useRetry((ids: string[]) => post('/jobs/retry-batch', { ids }))

const retryKey = ['retry-job'] as const
export const useRetryJob = () =>
  useRetry((request: RetryRequest) => post('/jobs/retry', request), retryKey)

// Refreshes the given queries only after a change from a previously loaded value.
function useRefreshOnChange(value: Job[] | Sticker[] | undefined, queryKeys: readonly QueryKey[]) {
  const client = useQueryClient()
  const previous = useRef(value)
  useEffect(() => {
    const before = previous.current
    previous.current = value
    if (before === undefined || value === undefined || sameIds(before, value)) return
    for (const queryKey of queryKeys) void client.invalidateQueries({ queryKey })
  }, [value, client, queryKeys])
}

// A new revision can change which characters a sticker shows and which subjects are unresolved.
// A completed job may also have closed a review. Membership never depends on analysis. Only the
// local worker writes a pending set note while it analyzes.
const catalogKeys: QueryKey[] = [
  keys.stickers,
  keys.usage,
  keys.characterBindings,
  keys.unidentified,
  keys.reviews,
]
if (!hostedDashboard) catalogKeys.push(keys.sets)
// A sticker refresh can pick up an import by another admin. Reload the new stickers' membership
// without requesting it again for every analysis revision.
const membershipKeys = [keys.collections, keys.sets, keys.scope]
const usageKeys = [keys.usage]
const reviewKeys = [keys.reviews]
// One job can replace another in the same state between reads. Compare IDs, not counts.
const inState = (jobs: Job[] | undefined, state: Job['state']) =>
  jobs?.filter((job) => job.state === state)

// When a job finishes, refresh the stickers whose active revision may have changed. A job that
// becomes held adds a held charge, and one that leaves held settled it. A reanalysis that ends
// in review adds a proposal, and a decision takes one away.
export function useQueueSync(jobs: Job[] | undefined, stickers: Sticker[] | undefined) {
  const client = useQueryClient()
  const retries = useMutationState({
    filters: { mutationKey: retryKey, status: 'success' },
    select: ({ state }) => ({
      jobId: (state.variables as RetryRequest).id,
      submittedAt: state.submittedAt,
    }),
  })
  const deadlines = useRef<Map<string, number> | undefined>(undefined)
  useEffect(() => {
    if (!hostedStickerAnalysis || !jobs || !stickers) return
    const now = Date.now()
    deadlines.current = pendingDeadlines(jobs, stickers, deadlines.current, now, retries)
    const until = Math.max(...deadlines.current.values())
    if (until <= now) return
    const timer = window.setInterval(() => {
      if (Date.now() >= until) return window.clearInterval(timer)
      if (document.hidden) return
      void client.refetchQueries({ queryKey: keys.jobs, type: 'active' }, { cancelRefetch: false })
    }, 4000)
    return () => window.clearInterval(timer)
  }, [client, jobs, stickers, retries])

  useEffect(() => {
    if (hostedDashboard) return
    // One stream per dashboard. The server sends a refresh on every connection, including
    // reconnects. Group bursts from a batch into one read without delaying a long batch.
    const events = new EventSource(jobEventsUrl)
    let timer: number | undefined
    // A stream can close while the page is idle because the owner session ended.
    events.onerror = () => void client.invalidateQueries({ queryKey: keys.session })
    events.onmessage = () => {
      if (timer !== undefined) return
      timer = window.setTimeout(() => {
        timer = undefined
        void client.invalidateQueries({ queryKey: keys.jobs })
      }, 200)
    }
    return () => {
      events.close()
      window.clearTimeout(timer)
    }
  }, [client])

  useRefreshOnChange(stickers, membershipKeys)
  useRefreshOnChange(inState(jobs, 'completed'), catalogKeys)
  useRefreshOnChange(inState(jobs, 'held'), usageKeys)
  useRefreshOnChange(inState(jobs, 'review'), reviewKeys)
}

export type RetryJob = ReturnType<typeof useRetryJob>
// What a retry button reads. A list can hold it steady between retries, unlike the whole mutation.
export type RetryControl = Pick<RetryJob, 'isPending' | 'variables' | 'submittedAt' | 'mutate'>
