import {
  useMutation,
  useQueryClient,
  type QueryKey,
  type UseMutationResult,
} from '@tanstack/react-query'
import { useCallback, useContext, useRef } from 'react'
import { assertAccount } from '../../api/client'
import { AccountContext } from './use-access'
import { useGone } from './use-gone'

type Callbacks<Output> = { onSuccess?: (output: Output) => void; onSettled?: () => void }

// TanStack Query skips the callbacks given to `mutate` while SessionGate hides the page. A form
// would then keep edits that are saved already, and a paid answer would be lost. Here they still
// run, for the latest call only, unless it was reset or the component is gone.
export function useReliableCallbacks<Input, Output>(
  mutation: UseMutationResult<Output, Error, Input>,
) {
  const gone = useGone()
  const latest = useRef<Callbacks<Output>>(undefined)
  const { mutateAsync, reset } = mutation
  const mutate = useCallback(
    (input: Input, callbacks: Callbacks<Output> = {}) => {
      latest.current = callbacks
      const finish = (report?: () => void) => {
        if (gone.current || latest.current !== callbacks) return
        report?.()
        callbacks.onSettled?.()
      }
      mutateAsync(input).then(
        (output) => finish(() => callbacks.onSuccess?.(output)),
        () => finish(), // Shown as the mutation's `error`.
      )
    },
    [mutateAsync, gone],
  )
  const forget = useCallback(() => {
    latest.current = undefined
    reset()
  }, [reset])
  return { ...mutation, mutate, reset: forget }
}

// A mutation that refreshes the given queries once it settles, whether it succeeded or failed. It
// can be the next step of an earlier one, so it only starts for the account of its component.
export function useAction<Input, Output>(
  run: (input: Input) => Promise<Output>,
  invalidate: readonly QueryKey[],
  mutationKey?: QueryKey,
) {
  const client = useQueryClient()
  const userId = useContext(AccountContext)?.userId
  return useReliableCallbacks(
    useMutation({
      mutationKey,
      mutationFn: async (input: Input) => {
        assertAccount(userId)
        return run(input)
      },
      onSettled: () =>
        Promise.all(invalidate.map((queryKey) => client.invalidateQueries({ queryKey }))),
    }),
  )
}
