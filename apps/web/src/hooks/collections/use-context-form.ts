import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { post } from '../../api/client'
import { keys } from '../../api/query-keys'
import { useAction } from '../app/use-action'
import { useCollections, useSets } from './use-collections'

export function useContextForm(collectionId?: string) {
  const client = useQueryClient()
  const collections = useCollections()
  const sets = useSets()
  const [choice, setChoice] = useState(collectionId)
  const [draft, setDraft] = useState<string>()
  const targets = [...(collections.data ?? []), ...(sets.data ?? [])]
  const target = targets.find((item) => item.id === choice) ?? targets[0]
  const current = target?.context ?? ''
  const text = draft ?? current
  const dirty = text.trim() !== current
  const save = useAction(
    async (context: string) => {
      const input = { id: target.id, context }
      if ('stickers' in target) await post('/sets/context', input)
      else await post('/collections/context', input)
      // The refresh that follows can be slow or fail, so show what the API accepted right away.
      for (const list of [keys.collections, keys.sets])
        client.setQueryData<typeof targets>(list, (items) =>
          items?.map((item) => {
            if (item.id === input.id) return { ...item, context }
            return item
          }),
        )
    },
    [keys.collections, keys.sets],
  )

  function edit(value?: string) {
    // A background refresh may insert a new first option while this draft is open.
    if (value !== undefined) setChoice(target.id)
    save.reset()
    setDraft(value)
  }

  function choose(id: string) {
    edit()
    setChoice(id)
  }

  function submit() {
    if (!target || !dirty || save.isPending) return
    save.mutate(text.trim(), { onSuccess: () => setDraft(undefined) })
  }

  return {
    failed: [collections, sets].find((query) => query.isError),
    loading: collections.isPending || sets.isPending,
    targets,
    target,
    text,
    dirty,
    save,
    choose,
    edit,
    submit,
  }
}
