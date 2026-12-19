import { useId, useRef, useState } from 'react'
import { canEditCatalog } from '../../dashboard'
import { useI18n } from '../../hooks/app/use-i18n'
import type { FollowSet, SetMembership } from '../../hooks/collections/use-collections'
import type { AnalysisState } from '../../hooks/queue/use-analysis-state'
import { isMember, type MemberGroup as Group } from '../../utils/collections/collection-members'
import { formatList } from '../../utils/i18n/format'
import type { AnalysisScope } from '../../utils/queue/analysis-counts'
import { AnalysisMarks } from '../queue/analysis-marks'
import { StartAnalysis } from '../queue/start-analysis'
import { StickerThumb } from '../sticker/sticker-thumb'
import { DisclosureButton } from '../ui/disclosure-button'
import { GroupHeader } from '../ui/group-header'
import { Panel } from '../ui/panel'
import { FollowToggle } from './follow-toggle'
import { FollowingBadge } from './following-badge'
import { MemberTile } from './member-tile'

// The second level of a collection: one sticker set, or its independent stickers. The set's first
// sticker stands for it. Excluded stickers keep their place, with a way back.
export function MemberGroup({
  group,
  follow,
  membership,
  analysis,
  onEmptied,
}: {
  group: Group
  follow: FollowSet
  membership: SetMembership
  analysis: AnalysisState
  // The group is about to leave the page, so focus needs another place.
  onEmptied: () => void
}) {
  const { messages, locale, t } = useI18n()
  const m = messages.collections
  const headingId = useId()
  const listId = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  const [open, setOpen] = useState(true)
  const { set } = group
  const tiles = group.tiles.filter((tile) => tile.state !== 'out')
  const picks = tiles.filter((tile) => tile.state === 'direct').length
  const members = tiles.filter(isMember).map((tile) => tile.sticker)
  // Independent stickers share no set to name or picture them, so the first one here stands in.
  let name = messages.library.independent
  let photo = tiles.at(0)?.sticker
  let scope: AnalysisScope | undefined
  if (set) {
    name = set.name
    photo = group.photo
    scope = { type: 'set', id: set.id }
  }
  let disclosure = m.showStickers
  if (open) disclosure = m.hideStickers

  // The removed sticker's button is gone, so focus stays with its group while that remains.
  function afterRemoval() {
    if (group.followed || picks > 1) heading.current?.focus({ preventScroll: true })
    else onEmptied()
  }

  return (
    <Panel role="group" aria-labelledby={headingId} className="flex flex-col gap-4 p-4 sm:p-5">
      <GroupHeader
        photo={<StickerThumb art={photo} size="lg" />}
        title={
          <>
            <h2
              id={headingId}
              ref={heading}
              tabIndex={-1}
              className="rounded-control text-title break-words"
            >
              {name}
            </h2>
            {group.followed && <FollowingBadge />}
          </>
        }
        facts={
          <>
            <span>{t(m.groupCount, { count: group.members, total: group.tiles.length })}</span>
            <AnalysisMarks counts={analysis.tally(members)} />
            {group.others.length > 0 && (
              <span>{t(m.overlap, { names: formatList(group.others, locale) })}</span>
            )}
          </>
        }
      >
        {scope && <StartAnalysis scope={scope} name={name} counts={analysis.countsOf(scope)} />}
        {canEditCatalog && set && (
          <FollowToggle
            set={set}
            followed={group.followed}
            follow={follow}
            onUnfollowed={() => {
              if (picks === 0) onEmptied()
            }}
          />
        )}
        <DisclosureButton
          look="icon"
          open={open}
          controls={listId}
          label={disclosure}
          name={name}
          onToggle={() => setOpen(!open)}
          className="max-sm:ml-auto"
        />
      </GroupHeader>
      {open && (
        <ul id={listId} className="grid grid-cols-results gap-x-2 gap-y-1">
          {tiles.map((tile) => (
            <MemberTile
              key={tile.sticker.id}
              tile={tile}
              status={analysis.statusOf(tile.sticker)}
              membership={membership}
              onRemoved={afterRemoval}
            />
          ))}
        </ul>
      )}
    </Panel>
  )
}
