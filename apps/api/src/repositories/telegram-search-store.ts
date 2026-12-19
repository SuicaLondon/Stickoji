import { and, arrayOverlaps, count, desc, eq, gte, lt, or, sql } from 'drizzle-orm'
import type { Pool, PoolClient } from 'pg'
import { orm, transaction } from '../platform/db.js'
import {
  collectionCharacters,
  privateSearchTurns,
  settings,
  revisions,
  stickers,
} from '../platform/schema.js'
import { characterQuery, matchCharacters } from '../search/characters.js'
import { keywordQuery } from '../search/keyword-query.js'
import { keywordSynonyms } from '../search/keyword-synonyms.js'
import { characterCatalog, hasAnyCharacter, matchesAll } from './character-search.js'
import { analysisDetails, keywordTerms, manualTerms } from './keyword-search.js'
import { telegramCandidates } from './scope-store.js'

// Keep recent update IDs across the UTC allowance reset to reject replayed requests.
export async function deleteExpiredSearchTurns(db: Pool | PoolClient) {
  await orm(db)
    .delete(privateSearchTurns)
    .where(lt(privateSearchTurns.created_at, sql`now() - interval '24 hours'`))
}

export function createTelegramSearchRepository(db: Pool) {
  const store = orm(db)

  async function browse(userId: number, collectionId: string, offset: number, limit: number) {
    const files = await telegramCandidates(store, userId, [collectionId])
      .limit(limit)
      .offset(offset)
    return files.map(({ stickerId, fileId }) => ({ id: stickerId, fileId }))
  }

  async function search(
    userId: number,
    collectionIds: string[],
    keyword: string,
    offset: number,
    limit: number,
    collectionName?: string,
  ) {
    const files = telegramCandidates(store, userId, collectionIds).as('files')
    const catalog = await characterCatalog(store)
    const {
      ids,
      rest: query,
      ambiguous,
      variants,
    } = matchCharacters(catalog, characterQuery(catalog, keyword, collectionName))
    if (ambiguous) return []
    const { allPatterns, patterns, subjects, preferred, phrase } = keywordQuery(query, catalog)
    const text = sql`lower(regexp_replace(trim(normalize(${revisions.data}->>'text', NFKC)), '[[:space:]]+', ' ', 'g'))`
    const tags = sql`lower(normalize(array_to_string(${stickers.manual_tags}, ' '), NFKC))`
    const content = sql`lower(normalize(concat_ws(' ', ${tags}, ${text},
      ${revisions.data}->>'description', ${revisions.data}->>'motion',
      ${analysisDetails(revisions.data)}), NFKC))`
    const keywords = keywordTerms(revisions.data)
    // A phrase cannot straddle two generated terms, but separate query words can match either.
    const phrases = sql`array_to_string(${keywords}, chr(10))`
    const filters = [matchesAll(store, ids, variants)]
    for (const subject of subjects) {
      filters.push(
        or(
          hasAnyCharacter(store, subject.ids),
          sql`${content} ~ ${subject.pattern}`,
          sql`${phrases} ~ ${subject.pattern}`,
        ),
      )
    }
    const order = []
    if (patterns.length) {
      const direct = sql`not exists (
        select 1 from unnest(${sql.param(patterns)}::text[]) as words(pattern)
        where ${content} !~ pattern and ${phrases} !~ pattern
      )`
      const synonyms = keywordSynonyms(query)
      if (synonyms) {
        // A synonym must match one complete label. Subject and costume filters still apply.
        const terms = sql.param(synonyms)
        filters.push(
          or(
            direct,
            arrayOverlaps(keywords, terms),
            arrayOverlaps(manualTerms(stickers.manual_tags), terms),
          ),
        )
        order.push(desc(direct))
      } else {
        filters.push(direct)
      }
    }

    // Preserve the original matches ahead of alternate word forms across pages.
    if (preferred.length)
      order.push(
        desc(
          sql`concat_ws(chr(10), ${content}, ${phrases}) ~ all(${sql.param(preferred)}::text[])`,
        ),
      )
    if (query)
      order.push(
        desc(sql`case when ${text} = ${query} then 7
      when ${text} ~ ${phrase} then 6
      when ${tags} ~ ${phrase} then 5
      when ${query} = any(${keywords}) then 4
      when ${phrases} ~ ${phrase} then 3
      when ${phrases} ~ all(${sql.param(allPatterns)}::text[]) then 2
      when ${content} ~ ${phrase} then 1 else 0 end`),
      )

    return store
      .select({ id: stickers.id, fileId: files.fileId })
      .from(files)
      .innerJoin(stickers, eq(files.stickerId, stickers.id))
      .leftJoin(revisions, eq(stickers.active_revision, revisions.id))
      .where(and(...filters))
      .orderBy(...order, stickers.id)
      .limit(limit)
      .offset(offset)
  }

  async function deliveryFile(
    userId: number,
    collectionIds: string[],
    stickerId: string,
  ): Promise<string | undefined> {
    const files = telegramCandidates(store, userId, collectionIds).as('files')
    const [match] = await store.select().from(files).where(eq(files.stickerId, stickerId))
    return match?.fileId
  }

  // Serialize the short allowance check with settings changes. Never hold a lock during inference.
  function claimTurn(userId: number, updateId: number) {
    return transaction(db, async (client) => {
      const ledger = orm(client)
      const [{ limit }] = await ledger
        .select({ limit: settings.daily_search_limit })
        .from(settings)
        .for('update')
      const [previous] = await ledger
        .select({ id: privateSearchTurns.update_id })
        .from(privateSearchTurns)
        .where(eq(privateSearchTurns.update_id, BigInt(updateId)))
      if (previous) return 'duplicate' as const
      const sender = BigInt(userId)
      const [{ used }] = await ledger
        .select({ used: count() })
        .from(privateSearchTurns)
        .where(
          and(
            eq(privateSearchTurns.telegram_user_id, sender),
            gte(privateSearchTurns.created_at, sql`date_trunc('day', now(), 'UTC')`),
          ),
        )
      if (used >= limit) return 'limit' as const
      const [row] = await ledger
        .insert(privateSearchTurns)
        .values({ update_id: BigInt(updateId), telegram_user_id: sender })
        .onConflictDoNothing()
        .returning({ id: privateSearchTurns.update_id })
      if (!row) return 'duplicate' as const
      return 'claimed' as const
    })
  }

  // Use profile links for discovery without searching stickers outside the subscription scope.
  async function characterCollections(characterId: string) {
    const rows = await store
      .select({ id: collectionCharacters.collectionId })
      .from(collectionCharacters)
      .where(eq(collectionCharacters.characterId, characterId))
    return rows.map(({ id }) => id)
  }

  return { browse, search, deliveryFile, claimTurn, characterCollections }
}
