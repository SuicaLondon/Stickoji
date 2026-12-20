import { z } from '@hono/zod-openapi'
import type { createLibraryService } from '../../services/library.js'
import type { JsonRoutes } from './json-routes.js'
import * as schema from '../schemas.js'

export function registerCatalogRoutes(
  routes: JsonRoutes,
  library: ReturnType<typeof createLibraryService>,
) {
  routes.get(
    '/collections',
    'List collections and membership rules',
    schema.collectionsSchema,
    () => library.listCollections(),
  )
  routes.post(
    '/collections',
    'Create a collection',
    schema.newCollection,
    schema.collectionSchema,
    (input) => library.createCollection(input.name),
  )
  routes.get('/sets', 'List local sticker sets', schema.setsSchema, () => library.listSets())
  routes.action(
    '/collections/context',
    'Edit or clear the collection context for future analyses',
    schema.contextRequest,
    schema.ok,
    (input) => library.updateContext('collection', input),
  )
  routes.action(
    '/sets/context',
    'Edit sticker set context or clear it to resume automatic generation on the next analysis',
    schema.contextRequest,
    schema.ok,
    (input) => library.updateContext('set', input),
  )
  routes.get(
    '/stickers',
    'Browse the entire sticker library',
    z.array(schema.libraryStickerSchema),
    () => library.listStickers(),
  )
  routes.post(
    '/stickers/sync',
    'Read sticker summaries changed since the last cursor. Replace the list on reset.',
    schema.syncRequest,
    schema.syncResponse(schema.libraryStickerSchema),
    ({ cursor }) => library.syncStickers(cursor),
  )
  routes.post(
    '/collections/set',
    'Follow or remove a sticker set',
    schema.followRequest,
    schema.ok,
    async (input) => {
      await library.followSet(input)
      return { ok: true }
    },
  )
  routes.post(
    '/collections/sticker',
    'Include, exclude or restore inherited membership',
    schema.membershipRequest,
    schema.ok,
    async (input) => {
      await library.setMembership(input)
      return { ok: true }
    },
  )
  routes.get(
    '/scope',
    'List effective sticker IDs for each collection',
    z.array(z.object({ collectionId: schema.id, stickerIds: z.array(schema.id) })),
    library.listScopes,
  )
  routes.post(
    '/scope',
    'Inspect eligible library items',
    schema.selection,
    schema.scopeSchema,
    (input) => library.inspectScope(input.collections),
  )
}
