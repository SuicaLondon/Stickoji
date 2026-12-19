import type { I18n } from '../../hooks/app/use-i18n'
import { useI18n } from '../../hooks/app/use-i18n'
import type { TelegramImported } from '../../hooks/import/use-telegram-import'
import { SetFollowChips } from '../collections/set-follow-chips'
import { ProgressStep } from '../ui/progress-step'
import { StepList } from '../ui/step-list'
import { ImportReceipt } from './import-receipt'
import { TelegramAnalysisStep } from './telegram-analysis-step'
import { TelegramStartAnalysis } from './telegram-start-analysis'

// A reused set downloaded nothing, so its import step reports the set's size instead of what
// was saved.
function outcome({ preview, receipt }: TelegramImported, { messages, t }: I18n) {
  const m = messages.import.telegram
  const count = receipt.stickerIds.length
  if (preview.alreadyImported)
    return {
      title: t(m.savedTitle, { name: preview.name }),
      saved: t(m.savedBody, { count }),
    }
  return {
    title: t(m.doneTitle, { name: preview.name }),
    saved: t(m.savedCount, { count }),
  }
}

// The imported set as two stages, the import and then its analysis, and the collections that can
// follow it right away.
export function TelegramReceipt({
  imported,
  onAnother,
}: {
  imported: TelegramImported
  onAnother: () => void
}) {
  const i18n = useI18n()
  const m = i18n.messages.import.telegram
  const { title, saved } = outcome(imported, i18n)
  return (
    <ImportReceipt title={title} anotherLabel={m.another} onAnother={onAnother}>
      <StepList label={m.progress}>
        <ProgressStep state="done" title={m.stepImport} description={saved} />
        {imported.preview.analysisEnabled && <TelegramAnalysisStep imported={imported} />}
      </StepList>
      <div className="flex w-full flex-col gap-3 border-t border-line pt-4">
        <SetFollowChips setId={imported.receipt.setId} />
        {imported.preview.analysisEnabled && <TelegramStartAnalysis imported={imported} />}
      </div>
    </ImportReceipt>
  )
}
