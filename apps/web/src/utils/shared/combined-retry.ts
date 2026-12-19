export type RetryableQuery = {
  error: unknown
  isError: boolean
  isFetching: boolean
  refetch: () => unknown
}

// One retry for several queries: it reports the first failure and refetches every failed query.
export function combinedRetry(queries: RetryableQuery[]) {
  const failed = queries.filter((query) => query.isError)
  if (failed.length === 0) return undefined
  return {
    error: failed[0].error,
    isFetching: failed.some((query) => query.isFetching),
    refetch: () => Promise.all(failed.map((query) => query.refetch())),
  }
}

export type CombinedRetry = NonNullable<ReturnType<typeof combinedRetry>>
