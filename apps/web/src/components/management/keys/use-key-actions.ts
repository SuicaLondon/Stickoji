import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { ApiError, post } from '../../../api/client'
import { keys } from '../../../api/query-keys'
import type { GetResponse, PostBody, PostResponse } from '../../../types/api'

export type ManagedKey = GetResponse<'/openai-keys'>['items'][number]
type Check = PostResponse<'/openai-keys/test'>
type Action = 'added' | 'updated' | 'erased' | 'checked'
type Feedback = {
  message: Action | 'failed' | 'setup' | 'missing' | 'invalid' | 'unreachable' | 'error'
  suffix?: string
  reason?: Check['error']
  tone: 'ok' | 'danger'
}

// Never echo provider errors or rejected request data.
function failure(error: unknown): Feedback['message'] {
  if (error instanceof ApiError) {
    if (error.status === 0) return 'unreachable'
    if (error.status === 400) return 'invalid'
    if (error.status === 404) return 'missing'
    if (error.status === 409) return 'setup'
  }
  return 'error'
}

export function useKeyActions() {
  const client = useQueryClient()
  const [pending, setPending] = useState<{ action: Action | 'refresh'; id?: string }>()
  const [feedback, setFeedback] = useState<Feedback>()

  // Only track an in-flight request. The credential never enters a mutation or retry queue.
  async function run(
    action: Action,
    request: Promise<Check | { ok: boolean } | { id: string }>,
    key?: ManagedKey,
  ) {
    setPending({ action, id: key?.id })
    setFeedback(undefined)
    try {
      const result = await request
      if ('error' in result && !result.ok) {
        setFeedback({
          tone: 'danger',
          message: 'failed',
          suffix: key?.suffix,
          reason: result.error,
        })
      } else {
        setFeedback({ tone: 'ok', message: action, suffix: key?.suffix })
      }
    } catch (error) {
      setFeedback({ tone: 'danger', message: failure(error) })
    } finally {
      await Promise.all(
        [keys.openAIKeys, keys.audit].map((queryKey) => client.invalidateQueries({ queryKey })),
      )
      setPending(undefined)
    }
  }

  return {
    pending,
    feedback,
    async refresh() {
      setPending({ action: 'refresh' })
      await client.invalidateQueries({ queryKey: keys.openAIKeys })
      setFeedback(undefined)
      setPending(undefined)
    },
    add: (body: PostBody<'/openai-keys/add'>) => run('added', post('/openai-keys/add', body)),
    update: (key: ManagedKey, patch: Omit<PostBody<'/openai-keys/update'>, 'id'>) =>
      run('updated', post('/openai-keys/update', { id: key.id, ...patch }), key),
    remove: (key: ManagedKey) => run('erased', post('/openai-keys/delete', { id: key.id }), key),
    check: (key: ManagedKey) => run('checked', post('/openai-keys/test', { id: key.id }), key),
  }
}

export type KeyActions = ReturnType<typeof useKeyActions>
