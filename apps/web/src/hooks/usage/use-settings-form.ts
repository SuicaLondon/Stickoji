import { useState } from 'react'
import type { PostBody, Settings } from '../../types/api'
import { microsToDollarText, parseInteger, parseNumber } from '../../utils/forms/parse'
import { readAmount } from './amount'
import { useSaveSettings } from './use-usage'

// Preserve typed decimals while editing. Formatting alone must never override a newer value.
function useNumberDraft(current: string, resetStatus: () => void) {
  const [draft, setDraft] = useState<{ text: string; base?: string }>()
  let value = current
  if (draft && (draft.base === undefined || draft.base === current)) value = draft.text

  function edit(text: string) {
    resetStatus()
    if (parseNumber(text) === Number(current)) setDraft({ text, base: current })
    else setDraft({ text })
  }

  return { value, edit, clear: () => setDraft(undefined) }
}

export function useSettingsForm(current: Settings) {
  const save = useSaveSettings()
  const budget = useNumberDraft(microsToDollarText(current.budget), save.reset)
  const limit = useNumberDraft(String(current.toolLimit), save.reset)
  const daily = useNumberDraft(String(current.dailySearchLimit), save.reset)
  const budgetMicros = readAmount(budget.value)
  const toolLimit = parseInteger(limit.value, 1, 50)
  const dailySearchLimit = parseInteger(daily.value, 0, 1000)
  const patch: PostBody<'/settings'> = {}
  if (budgetMicros !== null && budgetMicros !== current.budget) patch.budget = budgetMicros
  if (toolLimit !== null && toolLimit !== current.toolLimit) patch.toolLimit = toolLimit
  if (dailySearchLimit !== null && dailySearchLimit !== current.dailySearchLimit)
    patch.dailySearchLimit = dailySearchLimit
  const valid =
    budgetMicros !== null &&
    toolLimit !== null &&
    dailySearchLimit !== null &&
    Object.keys(patch).length > 0

  function submit() {
    if (!valid || save.isPending) return
    save.mutate(patch, {
      onSuccess() {
        budget.clear()
        limit.clear()
        daily.clear()
      },
    })
  }

  return {
    budget: { ...budget, invalid: budgetMicros === null },
    toolLimit: { ...limit, invalid: toolLimit === null },
    dailySearchLimit: { ...daily, invalid: dailySearchLimit === null },
    valid,
    submit,
    save,
  }
}
