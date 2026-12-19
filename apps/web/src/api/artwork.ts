import { queryOptions } from '@tanstack/react-query'
import { downloadArtwork } from './client'
import { keys } from './query-keys'

// A large desktop library can expose several dozen tiles in one paint.
const maxDownloads = 24
const waiting = new Set<() => void>()
let active = 0

function schedule(digest: string, signal: AbortSignal) {
  return new Promise<Blob>((resolve, reject) => {
    signal.throwIfAborted()
    function cancel() {
      waiting.delete(start)
      reject(signal.reason)
    }
    function start() {
      waiting.delete(start)
      signal.removeEventListener('abort', cancel)
      active++
      downloadArtwork(digest, signal)
        .then(resolve, reject)
        .finally(() => {
          active--
          const [next] = waiting
          next?.()
        })
    }
    if (active < maxDownloads) return start()
    waiting.add(start)
    signal.addEventListener('abort', cancel, { once: true })
  })
}

// Tiles, covers and the inspector share one download per digest. SessionGate
// clears these private blobs on logout, expiry and account changes.
export function artworkQuery(digest: string) {
  return queryOptions({
    queryKey: [...keys.artwork, digest],
    queryFn: ({ signal }) => schedule(digest, signal),
    retry: false,
    staleTime: Infinity,
    gcTime: 60_000,
  })
}
