import { ApiError, isQueueUnavailable } from '../../api/client'
import { hostedDashboard } from '../../dashboard'
import { useI18n } from './use-i18n'

// Map API failures to localized text. Server detail is shown only for validation errors.
export function useErrorMessage() {
  const { messages, t } = useI18n()
  return (error: unknown) => {
    if (!(error instanceof ApiError)) return messages.errors[500]
    if (hostedDashboard && error.status === 403) return messages.app.unavailable
    if (isQueueUnavailable(error)) return messages.errors.queueUnavailable
    if (error.status === 409 && error.message.includes('Name already exists'))
      return messages.errors.duplicateName
    if (error.status === 400) return t(messages.errors[400], { detail: error.message })
    const known = messages.errors[error.status as keyof typeof messages.errors]
    return known ?? messages.errors[500]
  }
}
