import { useI18n } from '../../hooks/app/use-i18n'
import { EmptyValue } from '../ui/empty-value'

// Values joined with a middle dot. Without values it says so, by default with "None".
export function ValueList({ values, empty }: { values: string[]; empty?: string }) {
  const { messages } = useI18n()
  if (values.length === 0) return <EmptyValue>{empty ?? messages.common.none}</EmptyValue>
  return <span>{values.join(' · ')}</span>
}
