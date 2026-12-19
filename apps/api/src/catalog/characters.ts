import { z } from 'zod'
import { maxCatalogNameLength } from './names.js'

const name = z.string().trim().min(1).max(maxCatalogNameLength)
const ids = z
  .array(z.uuid())
  .refine((values) => new Set(values).size === values.length, 'Duplicate IDs.')
export const characterDetails = z.object({
  aliases: z.array(name).max(20),
  species: z.string().trim().max(100),
  description: z.string().trim().max(500),
  visualFeatures: z.string().trim().max(500),
})
const references = z
  .array(z.uuid())
  .max(8)
  .refine((values) => new Set(values).size === values.length, 'Duplicate references.')
export const characterProfile = characterDetails.extend({
  name,
  avatarStickerId: z.uuid().nullable(),
  referenceStickerIds: references,
  collectionIds: ids,
})
export const createCharacter = characterProfile.partial().extend({ name }).strict()
export const editCharacter = characterProfile.partial().extend({ id: z.uuid() }).strict()
export const variantInput = z
  .object({
    id: z.uuid().optional(),
    characterId: z.uuid(),
    name,
    aliases: characterDetails.shape.aliases,
    visualFeatures: z.string().trim().min(1).max(500),
    costume: z.boolean(),
    avatarStickerId: z.uuid().nullable(),
  })
  .strict()
export const variantRecord = variantInput.required()
export type VariantInput = z.infer<typeof variantInput>
export type Variant = z.infer<typeof variantRecord>
export const characterRecord = characterProfile.extend({
  id: z.uuid(),
  variants: z.array(variantRecord).optional(),
})
export const characterCollection = z
  .object({ characterId: z.uuid(), collectionId: z.uuid(), linked: z.boolean() })
  .strict()
export const characterAssignment = z
  .object({
    characterId: z.uuid(),
    stickerIds: ids.refine((values) => values.length > 0, 'Select at least one sticker.'),
    mode: z.enum(['include', 'exclude', 'inherit']),
    variantId: z.uuid().nullable().optional(),
  })
  .strict()
  .refine(
    (v) => v.variantId === undefined || v.mode === 'include',
    'Only manual inclusion can set an appearance.',
  )
export const characterLinks = z.array(
  z.object({
    characterId: z.uuid(),
    stickerId: z.uuid(),
    inferred: z.boolean(),
    variantId: z.uuid().optional(),
    manual: z.enum(['include', 'exclude']).nullable(),
    linked: z.boolean(),
  }),
)
export const unidentified = z.array(
  z.object({ stickerId: z.uuid(), revisionId: z.uuid(), subjects: z.array(z.string()) }),
)
export const reviewCharacters = z.object({ stickerId: z.uuid(), revisionId: z.uuid() }).strict()
export const draftRequest = z
  .object({
    name,
    collectionIds: ids.optional(),
  })
  .strict()
export type ProfileInput = z.infer<typeof createCharacter> | z.infer<typeof editCharacter>
export type Assignment = z.infer<typeof characterAssignment>
export type DraftRequest = z.infer<typeof draftRequest>
export type CharacterDetails = z.infer<typeof characterDetails>
