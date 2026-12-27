import { useQueryClient, type QueryKey } from '@tanstack/react-query'
import { useState } from 'react'
import { ApiError, get, post } from '../../api/client'
import { keys } from '../../api/query-keys'
import type { Collection, StickerSet } from '../../types/api'
import { useAction } from '../app/use-action'
import { useGone } from '../app/use-gone'
import { useCollections, useSets } from './use-collections'

type Target = Collection | StickerSet

const noteOf = (target: Target | undefined) => target?.context ?? ''

export function useContextForm(collectionId?: string) {
  const client = useQueryClient()
  const gone = useGone()
  const collections = useCollections()
  const sets = useSets()
  const [choice, setChoice] = useState(collectionId)
  // The text being written, and the record as it was when that began.
  const [draft, setDraft] = useState<{ text: string; origin: Target }>()
  const targets: Target[] = [...(collections.data ?? []), ...(sets.data ?? [])]
  const listed = targets.find((item) => item.id === choice)
  // A record deleted elsewhere stays listed, so its draft never lands on another one.
  if (draft && !listed) targets.unshift(draft.origin)
  const target = listed ?? targets[0]
  const current = noteOf(target)
  const base = noteOf(draft?.origin ?? target)
  const text = draft?.text ?? current
  const context = text.trim()
  const dirty = context !== current
  // Text that matches the saved note is no edit. Kept as one, it would clash with the next change
  // made elsewhere, so that change settles it. Typing alone never does: it must not swap the text
  // under the cursor, or answer a question that is still open.
  const [seen, setSeen] = useState(current)
  if (seen !== current) {
    setSeen(current)
    if (draft && !dirty) setDraft({ text, origin: target })
    else if (context === seen) setDraft(undefined)
  }
  const clashes: 'note'[] = []
  if (dirty && current !== base) clashes.push('note')
  // The API replaces the whole note, so this reads it first. A note that is none of the known ones
  // stays as it is, and the result is false.
  const save = useAction(
    async ({ known, context }: { known: string[]; context: string }) => {
      let path: '/collections' | '/sets' = '/collections'
      let key: QueryKey = keys.collections
      if ('stickers' in target) {
        path = '/sets'
        key = keys.sets
      }
      // Read it here: a refetch that gets interrupted resolves with the older note instead.
      const latest: Target[] = await get(path)
      client.setQueryData(key, latest)
      const saved = latest.find((item) => item.id === target.id)
      if (!saved) throw new ApiError(404, 'Record not found.')
      const now = noteOf(saved)
      if (now !== context && !known.includes(now)) return false
      if (gone.current) return false
      await post(`${path}/context`, { id: target.id, context })
      // The refresh that follows can be slow or fail, so show what the API accepted right away.
      client.setQueryData<Target[]>(key, (items) =>
        items?.map((item) => {
          if (item.id === target.id) return { ...item, context }
          return item
        }),
      )
      setDraft(undefined)
      return true
    },
    [keys.collections, keys.sets],
  )

  function edit(value?: string) {
    // A background refresh may insert a new first option while this draft is open.
    if (value !== undefined) setChoice(target.id)
    save.reset()
    if (value === undefined) setDraft(undefined)
    else setDraft({ text: value, origin: draft?.origin ?? target })
  }

  function choose(id: string) {
    edit()
    setChoice(id)
  }

  // Saves this version, also over one saved elsewhere.
  function keepMine() {
    if (!target || !dirty || save.isPending) return
    save.mutate({ known: [base, current], context })
  }

  return {
    failed: [collections, sets].find((query) => query.isLoadingError),
    loading: collections.isPending || sets.isPending,
    targets,
    target,
    text,
    dirty,
    save,
    choose,
    edit,
    submit() {
      if (clashes.length === 0) keepMine()
    },
    clashes,
    refused: save.data === false,
    saving: save.isPending,
    keepMine,
    // Drops this version, so the form shows the saved one.
    takeSaved: () => edit(),
  }
}
