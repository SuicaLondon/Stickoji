import { useMemo, useState } from 'react'
import { same } from '../../utils/characters/character-form'
import { combinedRetry } from '../../utils/shared/combined-retry'
import { choiceGroups, choose, openFilter } from '../../utils/sticker/sticker-choice'
import { useMembership } from '../collections/use-membership'
import { useActiveAnalyses, useStickers } from './use-stickers'

// A choice of up to `max` stickers from the library. It starts from the current choice and only
// reaches the caller when it is confirmed, so cancelling leaves everything as it was.
export function useStickerChoice(initial: string[], max: number) {
  const [filter, setFilter] = useState(openFilter)
  // The form behind the picker can refresh while it is open, so this keeps what it opened with.
  const [opened] = useState(initial)
  const [selected, setSelected] = useState(opened)
  const stickers = useStickers()
  const all = useMemo(() => stickers.data ?? [], [stickers.data])
  const membership = useMembership()
  const analyses = useActiveAnalyses(all)
  const byId = new Map(all.map((sticker) => [sticker.id, sticker]))
  return {
    filter,
    setFilter,
    selected,
    unchanged: same(selected.toSorted(), opened.toSorted()),
    chosen: selected.flatMap((id) => byId.get(id) ?? []),
    toggle: (id: string) => setSelected((current) => choose(current, id, max)),
    remove: (id: string) => setSelected((current) => current.filter((value) => value !== id)),
    // Only a choice of several can fill up; a single choice is replaced instead.
    full: max > 1 && selected.length >= max,
    groups: choiceGroups(all, membership.sets, filter, { scopes: membership.scopes, analyses }),
    collections: membership.collections,
    sets: membership.sets,
    loaded: stickers.data !== undefined && membership.known,
    failed: combinedRetry([stickers]) ?? membership.failed,
  }
}
