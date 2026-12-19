import { telegramProblem, type TelegramStep } from '../../utils/import/telegram-problem'
import { useErrorMessage } from '../app/use-error-message'
import { useI18n } from '../app/use-i18n'

// Explain a failure for the step that failed, or fall back to the shared API messages.
export function useTelegramError() {
  const { messages } = useI18n()
  const errorMessage = useErrorMessage()
  return (step: TelegramStep, error: unknown) => {
    const problem = telegramProblem(step, error)
    if (problem === undefined) return errorMessage(error)
    return messages.import.telegram.problems[problem]
  }
}
