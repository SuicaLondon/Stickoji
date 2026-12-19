import { z } from '@hono/zod-openapi'
import * as schema from '../../catalog/characters.js'
import type { createCharacterService } from '../../services/characters.js'
import { byId, ok } from '../schemas.js'
import type { JsonRoutes } from './json-routes.js'

export function registerCharacterRoutes(
  routes: JsonRoutes,
  service: ReturnType<typeof createCharacterService>,
) {
  routes.get(
    '/characters',
    'List shared character profiles',
    z.array(schema.characterRecord),
    service.list,
  )
  routes.action(
    '/characters',
    'Create a character',
    schema.createCharacter,
    schema.characterRecord,
    service.save,
  )
  routes.action(
    '/characters/update',
    'Edit a profile and replace supplied lists',
    schema.editCharacter,
    schema.characterRecord,
    service.save,
  )
  routes.action(
    '/characters/variants',
    'Create or update a named appearance within a character',
    schema.variantInput,
    schema.variantRecord,
    service.saveVariant,
  )
  routes.action(
    '/characters/variants/delete',
    'Remove a variant and keep character bindings',
    byId,
    ok,
    service.removeVariant,
  )
  routes.action(
    '/characters/delete',
    'Delete a profile and its links only',
    byId,
    ok,
    service.remove,
  )
  routes.post(
    '/characters/collection',
    'Change a candidate for future analysis',
    schema.characterCollection,
    ok,
    async ({ characterId, collectionId, linked }) => {
      await service.collection(characterId, collectionId, linked)
      return { ok: true }
    },
  )
  routes.get(
    '/characters/bindings',
    'List automatic matches and manual decisions',
    schema.characterLinks,
    service.bindings,
  )
  routes.post(
    '/characters/stickers',
    'Include, exclude or restore automatic matches',
    schema.characterAssignment,
    ok,
    async (input) => {
      await service.assign(input)
      return { ok: true }
    },
  )
  routes.get(
    '/characters/unidentified',
    'Find unreviewed subjects in active analyses',
    schema.unidentified,
    service.unreviewed,
  )
  routes.action(
    '/characters/review',
    'Mark the current revision as reviewed',
    schema.reviewCharacters,
    ok,
    service.review,
  )
  routes.action(
    '/characters/draft/preview',
    'Validate collections and estimate the text draft cost',
    schema.draftRequest,
    z.object({ estimatedMicros: z.int() }),
    service.preview,
  )
  routes.action(
    '/characters/draft',
    'Generate a paid draft without saving a profile',
    schema.draftRequest.extend({ confirmed: z.literal(true) }),
    z.object({ draft: schema.characterDetails, costMicros: z.int().nullable() }),
    service.generate,
  )
}
