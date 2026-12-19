import { isEmbedding } from '../contracts/inference.js'
import type { SearchResult } from '../search/contracts.js'
import type { SearchRepository, SearchScope } from '../repositories/search-store.js'

type SearchInput = SearchScope & {
  query: string
  mode: 'text' | 'description' | 'vector'
  limit?: number
  includeEvidence?: boolean
}

// Calibrated on the pilot's 256-dimensional text embeddings. Cosine is not a probability.
const minimumSimilarity = 0.23
const maximumGap = 0.06
const tieTolerance = 0.01
const separationGap = 0.02

export function vectorMatches(ranked: SearchResult[]) {
  if (!ranked.length) return []
  const cutoff = Math.max(minimumSimilarity, ranked[0].score - maximumGap)
  const matches = ranked.filter((result) => result.score >= cutoff)
  // A single leader is insufficient evidence for tightening the usual cutoff.
  // Keep a group of near-tied leaders when the next candidate falls clearly behind.
  const end = matches.findIndex((result) => result.score < ranked[0].score - tieTolerance)
  if (end >= 2 && matches[end].score < matches[end - 1].score - separationGap) {
    return matches.slice(0, end)
  }
  return matches
}

// Descriptions are English. Words common to most stickers should not turn an
// otherwise unrelated caption into a match. Keep literal single-term searches.
const filler = new Set(
  'a an the to of in on at and or with is are by for from under into cute cartoon character characters sticker stickers'.split(
    ' ',
  ),
)

function descriptionTerms(query: string) {
  const terms = query.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
  const specific = [...new Set(terms.filter((word) => !filler.has(word)))]
  if (specific.length) return specific
  return [query.toLowerCase()]
}

type Embed = (query: string) => Promise<number[]>

export function createDocumentSearch(repository: SearchRepository) {
  return async function search(input: SearchInput, embed: Embed) {
    const { mode, query: rawQuery, limit: requestedLimit, ...scope } = input
    const query = rawQuery.trim().normalize('NFC').replace(/\s+/gu, ' ')
    const limit = requestedLimit ?? 8
    if (!scope.collections.length || !query || limit <= 0 || scope.snapshot?.length === 0) return []

    const options = { ...scope, limit }
    const strategy = {
      text: () =>
        repository.lookupDocuments(options, { mode: 'text', query, allExact: !requestedLimit }),
      description: () => {
        const normalized = query.normalize('NFKC')
        return repository.lookupDocuments(options, {
          mode: 'description',
          query: normalized,
          terms: descriptionTerms(normalized),
        })
      },
      vector: async () => {
        if (!(await repository.hasEmbeddings(scope))) return []
        const vector = await embed(query)
        if (!isEmbedding(vector)) throw new Error('Invalid query embedding')
        return repository.lookupDocuments(options, { mode: 'vector', vector })
      },
    }

    return strategy[mode]()
  }
}
