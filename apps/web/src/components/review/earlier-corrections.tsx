import { useEffect, useId, useRef } from 'react'
import { flushSync } from 'react-dom'
import { useI18n } from '../../hooks/app/use-i18n'
import type { AnalysisReview } from '../../hooks/review/use-analysis-review'
import { correctedBy } from '../../utils/review/embedding-reuse'
import { fieldLabels } from '../../utils/review/field-labels'
import { reviewFields } from '../../utils/review/review-fields'
import { Button } from '../ui/button'
import { Detail } from '../ui/detail'
import { Notice } from '../ui/notice'
import { FieldValue } from './field-value'

// Corrections typed for a review that has changed since, such as when another admin decided it.
// They wait above the review that came instead, which cannot be changed or decided until the admin
// uses them there or discards them.
export function EarlierCorrections({ review }: { review: AnalysisReview }) {
  const { messages } = useI18n()
  const r = messages.review
  const messageId = useId()
  const box = useRef<HTMLElement>(null)
  const { earlier, phase } = review
  const waiting = earlier !== undefined
  // The field being typed in is gone, so the box comes into view and takes its focus. The buttons
  // do not, so a key meant for the field gives no answer by accident. It happens only once,
  // although the effect runs again after SessionGate has hidden the page.
  const shown = useRef(false)
  useEffect(() => {
    if (waiting && !shown.current) {
      box.current?.scrollIntoView()
      if (document.activeElement === document.body) box.current?.focus({ preventScroll: true })
    }
    shown.current = waiting
  }, [waiting])
  if (earlier === undefined) return null
  const { corrections, subject } = earlier
  const data = correctedBy(review.current, corrections)
  const usable = phase === 'review' || phase === 'correct'
  let notReady: string | undefined
  if (!usable) notReady = r.earlier.notReady
  let happened = r.earlier.changed
  if (review.stale) happened = r.stale
  return (
    <section
      ref={box}
      tabIndex={-1}
      aria-labelledby={messageId}
      className="flex scroll-mt-40 flex-col gap-2 rounded-control"
    >
      <Notice
        tone="warn"
        className="flex-wrap"
        action={
          <span className="flex shrink-0 flex-wrap gap-1.5 max-lg:w-full max-lg:justify-end">
            <Button
              size="sm"
              unavailable={!usable}
              title={notReady}
              onClick={() => {
                const column = box.current?.parentElement
                flushSync(review.draft.applyEarlier)
                // Each editor takes focus as it opens, so the last one has it. Start at the first.
                column?.querySelector<HTMLElement>('textarea, input:not([type=radio])')?.focus()
              }}
            >
              {r.earlier.use}
            </Button>
            <Button size="sm" onClick={review.draft.discardEarlier}>
              {r.earlier.discard}
            </Button>
          </span>
        }
      >
        <div id={messageId}>
          <p>{happened}</p>
          <p>{r.earlier.kept}</p>
        </div>
      </Notice>
      <div className="flex flex-col gap-2.5 rounded-control bg-canvas px-3 py-2.5 text-small">
        {reviewFields
          .filter((field) => corrections[field] !== undefined)
          .map((field) => (
            <Detail key={field} label={messages.inspector[fieldLabels[field]]}>
              <FieldValue field={field} data={data} />
            </Detail>
          ))}
        {subject.trim() !== '' && <Detail label={r.addSubject}>{subject}</Detail>}
      </div>
    </section>
  )
}
