import { useState } from 'react'
import { post } from '../../api/client'
import { keys } from '../../api/query-keys'
import { useAction } from '../app/use-action'
import { useCollections, useSets } from './use-collections'

export function useContextForm(collectionId?: string) {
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
    (context: string) => {
      const input = { id: target.id, context }
      if ('stickers' in target) return post('/sets/context', input)
      return post('/collections/context', input)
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
