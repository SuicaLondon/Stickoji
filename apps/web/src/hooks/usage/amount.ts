import { parseMicros } from '../../utils/forms/parse'

// Budgets and verified charges both use signed 32-bit microdollars. Never round a typed amount.
export const maxDollars = 2_147_483_647 / 1_000_000

export function readAmount(text: string) {
  const micros = parseMicros(text, maxDollars)
  if (micros === null || micros / 1_000_000 !== Number(text)) return null
  return micros
}
