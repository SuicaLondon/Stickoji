// Form inputs arrive as text. These return null for anything the API would reject.

export function parseNumber(text: string) {
  if (text.trim() === '') return null
  const value = Number(text)
  if (!Number.isFinite(value)) return null
  return value
}

export function parseInteger(text: string, min: number, max: number) {
  const value = parseNumber(text)
  if (value === null || !Number.isInteger(value) || value < min || value > max) return null
  return value
}

// Dollars typed by the admin become integer microdollars, the unit the API stores.
export function parseMicros(text: string, maxDollars = Infinity) {
  const dollars = parseNumber(text)
  if (dollars === null || dollars < 0 || dollars > maxDollars) return null
  return Math.round(dollars * 1_000_000)
}

export const microsToDollarText = (micros: number) => String(micros / 1_000_000)
