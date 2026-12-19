import { and, desc, eq, exists, inArray, isNotNull, isNull, ne, or } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import type { Pool, PoolClient } from 'pg'
import { withVariants } from './variant-store.js'
import { orm } from '../platform/db.js'
import {
  characters,
  collectionCharacters,
  collections,
  collectionSets,
  jobs,
  overrides,
  setStickers,
  stickers,
  stickerSets,
} from '../platform/schema.js'

// A sibling with a live claim owns the pending set note. Use the same exclusion
// when scheduling so a blocked sticker does not cause an immediate wake loop.
export function contextInProgress(client: Pool | PoolClient) {
  const sibling = alias(setStickers, 'sibling')
  const running = alias(jobs, 'running')
  return orm(client)
    .select({ id: running.id })
    .from(setStickers)
    .innerJoin(stickerSets, eq(stickerSets.id, setStickers.set_id))
    .innerJoin(sibling, eq(sibling.set_id, stickerSets.id))
    .innerJoin(running, eq(running.sticker_id, sibling.sticker_id))
    .where(
      and(
        eq(setStickers.sticker_id, jobs.sticker_id),
        eq(stickerSets.context_source, 'pending'),
        eq(running.hosted, false),
        eq(running.state, 'running'),
        eq(running.stage, 'analysis'),
      ),
    )
}

// Set samples need a published analysis or an approved queued or running job.
async function referenceDigests(db: Pool, setId: string, stickerId: string) {
  const query = orm(db)
  const approvedJob = query
    .select({ id: jobs.id })
    .from(jobs)
    .where(
      and(
        eq(jobs.hosted, false),
        eq(jobs.sticker_id, stickers.id),
        inArray(jobs.state, ['queued', 'running']),
      ),
    )
  return query
    .select({ digest: stickers.digest })
    .from(setStickers)
    .innerJoin(stickers, eq(stickers.id, setStickers.sticker_id))
    .where(
      and(
        eq(setStickers.set_id, setId),
        ne(stickers.id, stickerId),
        or(isNotNull(stickers.active_revision), exists(approvedJob)),
      ),
    )
    .orderBy(stickers.moving, stickers.digest)
    .limit(3)
}

async function contextHints(db: Pool, stickerId: string) {
  const query = orm(db)
  const sets = await query
    .select({
      id: stickerSets.id,
      name: stickerSets.name,
      context: stickerSets.context,
      source: stickerSets.context_source,
    })
    .from(stickerSets)
    .innerJoin(setStickers, eq(setStickers.set_id, stickerSets.id))
    .where(eq(setStickers.sticker_id, stickerId))
    .orderBy(desc(eq(stickerSets.context_source, 'manual')), stickerSets.name)
  const inherited = query
    .select({ setId: collectionSets.set_id })
    .from(collectionSets)
    .innerJoin(setStickers, eq(setStickers.set_id, collectionSets.set_id))
    .where(
      and(eq(collectionSets.collection_id, collections.id), eq(setStickers.sticker_id, stickerId)),
    )
  const memberships = await query
    .select({ id: collections.id, name: collections.name, context: collections.context })
    .from(collections)
    .leftJoin(
      overrides,
      and(eq(overrides.collection_id, collections.id), eq(overrides.sticker_id, stickerId)),
    )
    .where(or(eq(overrides.mode, 'include'), and(isNull(overrides.mode), exists(inherited))))
    .orderBy(collections.name)
  const candidates = await query
    .selectDistinct({
      id: characters.id,
      name: characters.name,
      species: characters.species,
      aliases: characters.aliases,
      description: characters.description,
      visualFeatures: characters.visualFeatures,
    })
    .from(characters)
    .innerJoin(collectionCharacters, eq(collectionCharacters.characterId, characters.id))
    .where(
      inArray(
        collectionCharacters.collectionId,
        memberships.map((m) => m.id),
      ),
    )
    .orderBy(characters.name)
  const notes = memberships.filter((m) => m.context).map(({ name, context }) => ({ name, context }))
  return { sets, collections: notes, candidates: await withVariants(query, candidates) }
}

export function createContextRepository(db: Pool) {
  return {
    hints: (stickerId: string) => contextHints(db, stickerId),
    referenceDigests: (setId: string, stickerId: string) => referenceDigests(db, setId, stickerId),
  }
}

export type ContextRepository = ReturnType<typeof createContextRepository>
