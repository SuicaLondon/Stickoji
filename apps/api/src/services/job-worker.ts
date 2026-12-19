type JobListener = (event: 'refresh' | 'close') => void

// One local consumer. PostgreSQL owns the jobs, so startup also recovers a missed wake.
export function createJobWorker(
  runNext: () => Promise<boolean>,
  nextDelay: () => Promise<number | null>,
) {
  const listeners = new Set<JobListener>()
  let pending = false
  let resume: (() => void) | undefined

  function notify() {
    for (const listener of listeners) listener('refresh')
  }

  function wake() {
    pending = true
    resume?.()
    notify()
  }

  // A mutation may have released a reservation even when its provider call failed.
  function afterChange<Args extends unknown[], T>(action: (...args: Args) => Promise<T>) {
    return (...args: Args) => action(...args).finally(wake)
  }

  function wait(delay: number | null) {
    return new Promise<void>((resolve) => {
      let timer: NodeJS.Timeout | undefined
      resume = () => {
        clearTimeout(timer)
        resume = undefined
        resolve()
      }
      // A monthly reset may be further away than the largest Node timer.
      if (delay !== null) timer = setTimeout(resume, Math.max(25, Math.min(delay, 2_147_483_647)))
    })
  }

  async function run(signal: AbortSignal) {
    const stop = () => resume?.()
    signal.addEventListener('abort', stop)
    let backoff = 1000
    try {
      while (!signal.aborted) {
        pending = false
        try {
          const worked = await runNext()
          // A claim can also mark an expired lease held or a job paused.
          notify()
          if (signal.aborted) break
          if (worked) continue
          const delay = await nextDelay()
          backoff = 1000
          // A commit during either query must not be lost when we go to sleep.
          if (!pending && !signal.aborted) await wait(delay)
        } catch {
          if (signal.aborted) break
          console.error('Queue unavailable. Retrying shortly.')
          await wait(backoff)
          backoff = Math.min(60_000, backoff * 2)
        }
      }
    } finally {
      signal.removeEventListener('abort', stop)
      for (const listener of listeners) listener('close')
      listeners.clear()
    }
  }

  function subscribe(listener: JobListener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }

  return { run, wake, afterChange, subscribe }
}
