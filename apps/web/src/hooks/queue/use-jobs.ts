import { useMutationState, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { get, jobEventsUrl, post } from '../../api/client'
import { keys } from '../../api/query-keys'
import { hostedDashboard, hostedStickerAnalysis } from '../../dashboard'
import type { Job, Sticker } from '../../types/api'
import { hasPendingJobs, latestJobs } from '../../utils/queue/jobs'
import { pendingDeadlines } from '../../utils/queue/hosted-progress'
import { useAction } from '../app/use-action'

export function useJobs() {
  return useQuery({
    queryKey: keys.jobs,
    queryFn: () => get('/jobs'),
    // Keep progress moving through a temporary stream disconnect.
    refetchInterval: (query) => {
      if (!hostedDashboard && hasPendingJobs(query.state.data)) return 2000
      return false
    },
  })
}

// The newest job of each given sticker, in the given order. It waits for a job list fetched
// after the caller mounted, so a receipt never shows the states from before its import.
export function useStickerJobs(ids: readonly string[]) {
  const jobs = useJobs()
  if (!jobs.isSuccess || !jobs.isFetchedAfterMount) return undefined
  const latest = latestJobs(jobs.data)
  return ids.flatMap((id) => latest.get(id) ?? [])
}

const retryKey = ['retry-job'] as const
export const useRetryJob = () =>
  useAction((id: string) => post('/jobs/retry', { id }), [keys.jobs, keys.usage], retryKey)

// Refreshes the given queries whenever the count changes after its first known value.
function useRefreshOnChange(count: number | undefined, queryKeys: readonly QueryKey[]) {
  const client = useQueryClient()
  const previous = useRef(count)
  useEffect(() => {
    const changed = previous.current !== undefined && count !== previous.current
    previous.current = count
    if (count === undefined || !changed) return
    for (const queryKey of queryKeys) void client.invalidateQueries({ queryKey })
  }, [count, client, queryKeys])
}

// A new revision can change which characters a sticker shows and which subjects are unresolved.
// A completed job may also have closed a review.
const catalogKeys = [
  keys.stickers,
  keys.sets,
  keys.scope,
  keys.usage,
  keys.characterBindings,
  keys.unidentified,
  keys.reviews,
]
const usageKeys = [keys.usage]
const reviewKeys = [keys.reviews]
const inState = (jobs: Job[] | undefined, state: Job['state']) =>
  jobs?.filter((job) => job.state === state).length

// When a job finishes, refresh the stickers whose active revision may have changed. A job that
// becomes held adds a held charge, and one that leaves held settled it. A reanalysis that ends
// in review adds a proposal, and a decision takes one away.
export function useQueueSync(jobs: Job[] | undefined, stickers: Sticker[] | undefined) {
  const client = useQueryClient()
  const retries = useMutationState({
    filters: { mutationKey: retryKey, status: 'success' },
    select: ({ state }) => ({ jobId: String(state.variables), submittedAt: state.submittedAt }),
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

  useRefreshOnChange(inState(jobs, 'completed'), catalogKeys)
  useRefreshOnChange(inState(jobs, 'held'), usageKeys)
  useRefreshOnChange(inState(jobs, 'review'), reviewKeys)
}

export type RetryJob = ReturnType<typeof useRetryJob>
