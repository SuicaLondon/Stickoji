import { ApiError } from '../../api/client'
import { useErrorMessage } from '../app/use-error-message'
import { useI18n } from '../app/use-i18n'

// A failed draft may still have reserved part of the budget, so it points to Usage & settings
// before anyone tries again. Nothing retries it on its own.
export function useDraftError() {
  const { messages } = useI18n()
  const errorMessage = useErrorMessage()
  return (error: unknown) => {
    if (!(error instanceof ApiError)) return errorMessage(error)
    if (error.status === 502) return messages.characters.draft.failed
    if (error.status === 409 && error.message.toLowerCase().includes('budget'))
      return messages.characters.draft.budget
    return errorMessage(error)
  }
}
