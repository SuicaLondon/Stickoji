import type { Analysis } from '../../types/api'
import type { Decision, Edits } from './review-fields'

// The analysis a decision publishes, built as the API builds it from the stored versions. A
// field taken from the proposal is copied even where the proposal lacks it, and a corrected
// list of characters brings its identities and appearances along. Keep returns nothing.
export function publishedBy(
  current: Analysis,
  proposal: Analysis,
  decision: Decision,
): Analysis | undefined {
  if (decision.action === 'keep') return undefined
  if (decision.action === 'accept') return proposal
  const merged: Analysis = { ...current }
  const copy = <K extends keyof Analysis>(field: K) => {
    merged[field] = proposal[field]
  }
  for (const field of decision.fromCandidate) {
    copy(field)
    if (field === 'characters') {
      copy('characterIds')
      copy('variantIds')
    }
  }
  if (decision.edits === undefined) return merged
  return correctedBy(merged, decision.edits)
}

// A version with corrections in place of its own fields.
export const correctedBy = (version: Analysis, edits: Edits): Analysis => ({
  ...version,
  ...editedFields(edits),
})

// Corrections as the API reads them: labels lose their surrounding spaces, lettering keeps them.
function editedFields(edits: Edits): Record<string, unknown> {
  const { characters, ...rest } = edits
  const fields: Record<string, unknown> = {}
  for (const [field, value] of Object.entries(rest)) fields[field] = trimmed(field, value)
  if (characters === undefined) return fields
  fields.characters = characters.map((character) => character.name.trim())
  fields.characterIds = characters.map((character) => character.characterId)
  fields.variantIds = characters.map((character) => character.variantId)
  return fields
}

function trimmed(field: string, value: unknown): unknown {
  if (field === 'text' || field === 'keywords') return value
  if (typeof value === 'string') return value.trim()
  if (Array.isArray(value)) return value.map((item: unknown) => trimmed(field, item))
  return value
}

// The API reuses the current embedding when a decision publishes the same analysis apart from its
// keywords, and either version has keywords. It compares the stored structures exactly: a field
// present but empty is not a missing one. Corrections saved as a proposal never reuse it.
export function reusesEmbedding(current: Analysis, published: Analysis | undefined) {
  if (published === undefined) return false
  const { keywords: before, ...rest } = current
  const { keywords: after, ...next } = published
  return (before !== undefined || after !== undefined) && sameStructure(rest, next)
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

// Deep, strict equality of plain data: arrays in order, and objects with the same own keys, so a
// key set to undefined differs from a missing one.
export function sameStructure(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    return a.every((item: unknown, index) => sameStructure(item, b[index]))
  }
  if (!isRecord(a) || !isRecord(b)) return false
  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) return false
  return keys.every((key) => Object.hasOwn(b, key) && sameStructure(a[key], b[key]))
}
