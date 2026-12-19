import { useAnalysisState } from '../../hooks/queue/use-analysis-state'
import type { TelegramImported } from '../../hooks/import/use-telegram-import'
import type { AnalysisScope } from '../../utils/queue/analysis-counts'
import { StartAnalysis } from '../queue/start-analysis'

export function TelegramStartAnalysis({ imported }: { imported: TelegramImported }) {
  const { countsOf } = useAnalysisState()
  const scope: AnalysisScope = { type: 'set', id: imported.receipt.setId }
  return (
    <div className="flex flex-row-reverse flex-wrap items-center justify-end gap-2 empty:hidden">
      <StartAnalysis scope={scope} name={imported.preview.name} counts={countsOf(scope)} />
    </div>
  )
}
