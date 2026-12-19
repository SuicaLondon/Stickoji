import { useI18n } from '../../hooks/app/use-i18n'
import type { TelegramPreview } from '../../types/api'
import { Notice } from '../ui/notice'
export function TelegramAnalysisNote({ preview }: { preview: TelegramPreview }) {
  const { messages } = useI18n()
  const m = messages.import.telegram
  if (preview.alreadyImported) return <Notice>{m.saved}</Notice>
  return <Notice>{m.analysisOn}</Notice>
}
