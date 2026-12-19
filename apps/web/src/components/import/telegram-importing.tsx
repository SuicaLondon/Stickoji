import { hostedStickerAnalysis } from '../../dashboard'
import { useI18n } from '../../hooks/app/use-i18n'
import type { Messages } from '../../locales/en'
import type { TelegramPreview } from '../../types/api'
import { importingStatus } from '../../utils/import/telegram-status'
import { ProgressBar } from '../ui/progress-bar'
import { ProgressStep, type StepState } from '../ui/progress-step'
import { StepList } from '../ui/step-list'

function analysisPlan(
  preview: TelegramPreview,
  m: Messages['import']['telegram'],
): { state: StepState; description: string } {
  if (preview.alreadyImported) return { state: 'skipped', description: m.queueReuse }
  if (hostedStickerAnalysis) return { state: 'waiting', description: m.hostedAnalysis }
  return { state: 'waiting', description: m.queueAfter }
}

// The preview's progress while the set downloads and saves. The confirmation answers only once
// the whole set is saved, so the bar shows no count or percentage.
export function TelegramImporting({ preview }: { preview: TelegramPreview }) {
  const { messages, t } = useI18n()
  const m = messages.import.telegram
  const plan = analysisPlan(preview, m)
  return (
    <StepList label={m.progress}>
      <ProgressStep
        state="active"
        title={m.stepImport}
        description={importingStatus(preview, m, t)}
      >
        <ProgressBar label={t(m.importingSet, { name: preview.name })} />
      </ProgressStep>
      {preview.analysisEnabled && (
        <ProgressStep state={plan.state} title={m.stepAnalysis} description={plan.description} />
      )}
    </StepList>
  )
}
