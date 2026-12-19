const dayMs = 86_400_000

export function scheduleSearchTurnCleanup(cleanup: () => Promise<void>, signal: AbortSignal) {
  if (signal.aborted) return
  let timer: NodeJS.Timeout | undefined
  signal.addEventListener('abort', () => clearTimeout(timer), { once: true })

  async function run() {
    try {
      await cleanup()
    } catch {
      console.warn('Could not clean up expired AI search requests. Will retry at midnight UTC.')
    }
    if (signal.aborted) return
    const untilMidnight = dayMs - (Date.now() % dayMs)
    timer = setTimeout(run, untilMidnight).unref()
  }

  // Catch up on missed days while the startup database connection is still warm.
  void run()
}
