import { useState } from 'react'
import type { Revision, Sticker } from '../../types/api'
import { changedFields, reviewFields, valuesOf } from '../../utils/review/review-fields'
import { useHistory } from '../sticker/use-stickers'

type Side = 'from' | 'to'

// Two published revisions of one sticker, read-only. It starts with the newest and the one
// before it; either side can be any revision.
export function useRevisionCompare(sticker: Sticker) {
  const history = useHistory(sticker.id, sticker.active_revision)
  const revisions = history.data ?? []
  const [chosen, setChosen] = useState<Partial<Record<Side, string>>>({})
  const from = revisions.find((revision) => revision.id === chosen.from) ?? revisions[1]
  const to = revisions.find((revision) => revision.id === chosen.to) ?? revisions[0]
  let pair
  if (from !== undefined && to !== undefined) {
    const changed = changedFields(valuesOf(from.data), valuesOf(to.data))
    pair = {
      from,
      to,
      changed,
      unchanged: reviewFields.filter((field) => !changed.includes(field)),
    }
  }
  return {
    history,
    revisions,
    pair,
    numberOf: (revision: Revision) => revisions.length - revisions.indexOf(revision),
    choose: (side: Side, id: string) => setChosen((current) => ({ ...current, [side]: id })),
  }
}

export type RevisionCompareState = ReturnType<typeof useRevisionCompare>
