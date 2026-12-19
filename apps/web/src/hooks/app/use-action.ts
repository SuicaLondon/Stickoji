import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query'

// A mutation that refreshes the given queries once it settles, whether it succeeded or failed.
export function useAction<Input, Output>(
  run: (input: Input) => Promise<Output>,
  invalidate: readonly QueryKey[],
  mutationKey?: QueryKey,
) {
  const client = useQueryClient()
  return useMutation({
    mutationKey,
    mutationFn: run,
    onSettled: () =>
      Promise.all(invalidate.map((queryKey) => client.invalidateQueries({ queryKey }))),
  })
}
