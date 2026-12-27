import { Columns2, PenLine } from 'lucide-react'
import { canAnalyzeSticker } from '../../dashboard'
import { useAccess } from '../../hooks/app/use-access'
import { useI18n } from '../../hooks/app/use-i18n'
import { routeHref, useRoute } from '../../hooks/app/use-route'
import { useHistory } from '../../hooks/sticker/use-stickers'
import type { Job, Sticker } from '../../types/api'
import { isOpen } from '../../utils/queue/jobs'
import { catalogCode } from '../../utils/sticker/catalog-code'
import { StickerCharacters } from '../characters/sticker-characters'
import { AnalysisReview } from '../review/analysis-review'
import { RevisionCompare } from '../review/revision-compare'
import { ButtonLink } from '../ui/button-link'
import { Drawer } from '../ui/drawer'
import { Hint } from '../ui/hint'
import { RetryNotice } from '../ui/retry-notice'
import { Section } from '../ui/section'
import { ActiveAnalysis } from './active-analysis'
import { AnalysisActions } from './analysis-actions'
import { InspectorArtwork } from './inspector-artwork'
import { InspectorHeader } from './inspector-header'
import { MembershipList } from './membership-list'
import { RevisionHistory } from './revision-history'
import { TagEditor } from './tag-editor'

// Beside the library on wide screens; a modal drawer below xl. Per-sticker state such as the
// tag draft and the last analysis request resets when another sticker opens. The analysis
// review and the revision comparison open over it from the link, so the queue can open a
// review directly and a refresh keeps it open.
export function StickerInspector({
  sticker,
  job,
  onClose,
}: {
  sticker: Sticker
  job: Job | undefined
  onClose: () => void
}) {
  const { canViewUsage } = useAccess()
  const { messages } = useI18n()
  const { params, navigate } = useRoute()
  const m = messages.inspector
  const r = messages.review
  const history = useHistory(sticker.id, sticker.active_revision)
  const showHistory = !history.isError || history.data !== undefined
  const panel = params.get('analysis')
  const closePanel = () => navigate('library', { sticker: sticker.id })
  const panelHref = (analysis: string) => routeHref('library', { sticker: sticker.id, analysis })
  // A correction becomes a job, and a sticker has one unfinished job at a time.
  const correctable = canAnalyzeSticker(sticker) && sticker.active_revision !== null && !isOpen(job)
  const comparable = (history.data?.length ?? 0) > 1
  return (
    <Drawer label={catalogCode(sticker.digest)} itemKey={sticker.id} onClose={onClose}>
      <InspectorHeader sticker={sticker} onClose={onClose} />
      <InspectorArtwork sticker={sticker} />
      <AnalysisActions key={sticker.id} sticker={sticker} job={job} />
      <Section
        title={m.fields}
        action={
          correctable && (
            <ButtonLink
              size="sm"
              variant="ghost"
              href={panelHref('review')}
              aria-label={r.correctTitle}
            >
              <PenLine aria-hidden className="size-3.5" />
              {r.correct}
            </ButtonLink>
          )
        }
      >
        {history.isError && <RetryNotice query={history} />}
        {showHistory && <ActiveAnalysis revisions={history.data} />}
      </Section>
      <Section title={m.identities}>
        <StickerCharacters key={sticker.id} sticker={sticker} />
      </Section>
      <Section title={m.manualTags}>
        <TagEditor key={sticker.id} stickerId={sticker.id} tags={sticker.manual_tags} />
      </Section>
      <Section title={m.collections}>
        <MembershipList sticker={sticker} />
      </Section>
      {showHistory && (
        <Section
          title={m.history}
          action={
            comparable && (
              <ButtonLink
                size="sm"
                variant="ghost"
                href={panelHref('compare')}
                aria-label={r.compareTitle}
              >
                <Columns2 aria-hidden className="size-3.5" />
                {r.compare}
              </ButtonLink>
            )
          }
        >
          <RevisionHistory revisions={history.data} />
          {canViewUsage && <Hint size="data">{m.noUsage}</Hint>}
        </Section>
      )}
      <Section title={m.digest}>
        <p className="font-mono text-data break-all text-muted">{sticker.digest}</p>
      </Section>
      {panel === 'review' && (
        <AnalysisReview
          key={`review/${sticker.id}`}
          sticker={sticker}
          job={job}
          onClose={closePanel}
        />
      )}
      {panel === 'compare' && <RevisionCompare sticker={sticker} onClose={closePanel} />}
    </Drawer>
  )
}
