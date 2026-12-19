import { and, cosineDistance, desc, eq, gt, isNotNull, lte, or, sql } from 'drizzle-orm'
import type { Pool } from 'pg'
import { analysisDetails, keywordTerms } from './keyword-search.js'
import { collectionHints, eligibleStickers, telegramCandidates } from './scope-store.js'
import type { SearchResult } from '../search/contracts.js'
import { orm } from '../platform/db.js'
import {
  characterCatalog,
  hasCharacter,
  matchesAll,
  visibleCharacterIds,
} from './character-search.js'
import { revisions, stickers } from '../platform/schema.js'
import type { VariantFilter } from '../search/characters.js'

export type SearchScope = {
  variants?: VariantFilter[]
  collections: string[]
  snapshot?: string[]
  moving?: boolean
  characterIds?: string[]
}

type SearchOptions = SearchScope & { limit: number; includeEvidence?: boolean }
type DocumentMatch =
  | { mode: 'text'; query: string; allExact: boolean }
  | { mode: 'description'; query: string; terms: string[] }
  | { mode: 'vector'; vector: number[] }
  | { mode: 'character' }

function searchMembers(store: ReturnType<typeof orm>, collections: string[], userId?: number) {
  if (userId !== undefined) return telegramCandidates(store, userId, collections).as('eligible')
  return eligibleStickers(store, collections).as('eligible')
}

async function resolveScope(
  db: Pool,
  collections: string[],
  userId?: number,
  characterIds: string[] = [],
  variants: VariantFilter[] = [],
) {
  if (!collections.length) return { ids: [], total: 0 }
  const store = orm(db)
  const eligible = searchMembers(store, collections, userId)
  const rows = await store
    .select({
      revision: stickers.active_revision,
      id: eligible.stickerId,
      identified: sql<boolean>`${hasCharacter(store)}`,
      tagged: sql<boolean>`cardinality(${stickers.manual_tags}) > 0`,
    })
    .from(eligible)
    .innerJoin(stickers, eq(stickers.id, eligible.stickerId))
    .where(matchesAll(store, characterIds, variants))
  const ids: string[] = []
  for (const { id, revision, tagged, identified } of rows) {
    if (revision || identified || (userId !== undefined && tagged)) ids.push(id)
  }
  return { ids, total: rows.length }
}

function indexedDocuments(store: ReturnType<typeof orm>, input: SearchScope, userId?: number) {
  const eligible = searchMembers(store, input.collections, userId)
  let indexed = isNotNull(revisions.id)
  if (userId !== undefined)
    indexed = sql`(${revisions.id} is not null or cardinality(${stickers.manual_tags}) > 0)`
  let motion
  if (input.moving !== undefined) motion = eq(stickers.moving, input.moving)
  return store
    .select({
      id: stickers.id,
      text: sql<string>`coalesce(${revisions.data}->>'text', '')`.as('text'),
      description: sql<string>`coalesce(${revisions.data}->>'description', '')`.as('description'),
      moving: stickers.moving,
      data: revisions.data,
      manualTags: stickers.manual_tags,
      embedding: revisions.embedding,
    })
    .from(stickers)
    .innerJoin(eligible, eq(stickers.id, eligible.stickerId))
    .leftJoin(revisions, eq(stickers.active_revision, revisions.id))
    .where(
      and(
        or(indexed, hasCharacter(store)),
        matchesAll(store, input.characterIds ?? [], input.variants),
        input.snapshot && sql`${stickers.id} = any(${sql.param(input.snapshot)}::uuid[])`,
        motion,
      ),
    )
    .as('documents')
}

async function hasEmbeddings(db: Pool, scope: SearchScope, userId?: number) {
  const store = orm(db)
  const documents = indexedDocuments(store, scope, userId)
  const [available] = await store
    .select({ id: documents.id })
    .from(documents)
    .where(isNotNull(documents.embedding))
    .limit(1)
  return !!available
}

async function lookupDocuments(
  db: Pool,
  input: SearchOptions,
  match: DocumentMatch,
  userId?: number,
): Promise<(SearchResult & { evidence?: string })[]> {
  const store = orm(db)
  const documents = indexedDocuments(store, input, userId)
  const { limit } = input

  // Keep extra context internal to the agent and bound each field independently.
  const evidence =
    sql<string>`concat_ws(' ', case when ${documents.moving} then 'animated' else 'static' end,
      left(${documents.data}->>'motion', 80), left(array_to_string(${documents.manualTags}, ', '), 64),
      left(${documents.data}->>'characters', 100), left(${documents.data}->>'emotions', 48),
      left(${documents.data}->>'actions', 80), left(${documents.data}->>'intent', 100),
      left(${documents.data}->>'tags', 64))`.as('evidence')
  const fields = {
    id: documents.id,
    text: documents.text,
    description: documents.description,
    ...(input.includeEvidence && { evidence }),
  }

  if (match.mode === 'character') {
    return store
      .select({ ...fields, score: sql<number>`1` })
      .from(documents)
      .orderBy(documents.id)
      .limit(limit)
  }

  if (match.mode === 'vector') {
    const score = sql<number>`1 - (${cosineDistance(documents.embedding, match.vector)})`.as(
      'score',
    )
    return store
      .select({ ...fields, score })
      .from(documents)
      .where(isNotNull(documents.embedding))
      .orderBy(desc(score), documents.id)
      .limit(limit)
  }

  const { query } = match
  if (match.mode === 'description') {
    const { terms } = match
    const content = sql`lower(normalize(concat_ws(' ', ${documents.description},
      ${documents.data}->>'motion', ${analysisDetails(documents.data)},
      array_to_string(${documents.manualTags}, ' '),
      array_to_string(${keywordTerms(documents.data)}, chr(10))), NFKC))`
    const hits = sql`(select count(*) from unnest(${sql.param(terms)}::text[]) as words(term)
      where strpos(${content}, term) > 0)`
    const score = sql<number>`case when strpos(${content}, lower(${query})) > 0 then 1.0
      else ${hits}::float8 / ${terms.length + 1} end`.as('score')
    return store
      .select({ ...fields, score })
      .from(documents)
      .where(gt(hits, 0))
      .orderBy(desc(score), documents.id)
      .limit(limit)
  }

  const lettering = sql<string>`lower(regexp_replace(trim(normalize(${documents.text}, NFC)), '[[:space:]]+', ' ', 'g'))`
  const exact = eq(lettering, sql`lower(${query})`)
  const partial = gt(sql`strpos(${lettering}, lower(${query}))`, 0)
  const score = sql<number>`(case when ${exact} then 1.0 else 0.5 end)::float8`.as('score')
  if (!match.allExact) {
    return store
      .select({ ...fields, score })
      .from(documents)
      .where(partial)
      .orderBy(desc(score), documents.id)
      .limit(limit)
  }

  // Return all exact lettering matches, followed by partial matches up to the default limit.
  const ranked = store
    .select({
      ...fields,
      evidence,
      score,
      position: sql<number>`row_number() over (order by ${exact} desc, ${documents.id})`.as(
        'position',
      ),
    })
    .from(documents)
    .where(partial)
    .as('ranked')
  const results = {
    id: ranked.id,
    text: ranked.text,
    description: ranked.description,
    score: ranked.score,
    ...(input.includeEvidence && { evidence: ranked.evidence }),
  }
  return store
    .select(results)
    .from(ranked)
    .where(or(eq(ranked.score, 1), lte(ranked.position, limit)))
    .orderBy(desc(ranked.score), ranked.id)
}

export function createSearchRepository(db: Pool, userId?: number) {
  return {
    characters: async () => characterCatalog(orm(db)),
    visibleCharacters: async (ids: string[]) => visibleCharacterIds(orm(db), ids),
    scope: (collections: string[], characterIds?: string[], variants?: VariantFilter[]) =>
      resolveScope(db, collections, userId, characterIds, variants),
    hints: (collections: string[]) => Promise.resolve(collectionHints(db, collections, userId)),
    hasEmbeddings: (scope: SearchScope) => hasEmbeddings(db, scope, userId),
    lookupDocuments: (input: SearchOptions, match: DocumentMatch) =>
      lookupDocuments(db, input, match, userId),
  }
}

export type SearchRepository = ReturnType<typeof createSearchRepository>
