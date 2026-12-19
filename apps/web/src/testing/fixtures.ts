import type {
  Analysis,
  Character,
  CharacterBinding,
  Collection,
  Job,
  Sticker,
  StickerSet,
} from '../types/api'

// Minimal API records for unit tests. Each takes the fields a test cares about.

export const sticker = (id: string, fields: Partial<Sticker> = {}): Sticker => ({
  id,
  digest: `${id}digest`,
  format: 'png',
  moving: false,
  active_revision: null,
  manual_tags: [],
  ...fields,
})

export const stickerSet = (id: string, stickers: string[], name = id): StickerSet => ({
  id,
  name,
  stickers,
})

export const collection = (id: string, fields: Partial<Collection> = {}): Collection => ({
  id,
  name: id,
  sets: [],
  overrides: [],
  ...fields,
})

export const job = (id: string, fields: Partial<Job> = {}): Job => ({
  id,
  sticker_id: 's1',
  attempt_id: null,
  state: 'queued',
  stage: 'analysis',
  attempts: 0,
  error: null,
  created_at: '2026-12-01T00:00:00.000Z',
  ...fields,
})

export const analysis = (fields: Partial<Analysis> = {}): Analysis => ({
  description: '',
  text: '',
  characters: [],
  actions: [],
  emotions: [],
  intent: [],
  tags: [],
  motion: null,
  ...fields,
})

export const character = (id: string, fields: Partial<Character> = {}): Character => ({
  id,
  name: id,
  aliases: [],
  species: '',
  description: '',
  visualFeatures: '',
  avatarStickerId: null,
  referenceStickerIds: [],
  collectionIds: [],
  ...fields,
})

// A binding as the API reports it: linked follows a manual decision, else the AI match.
export function binding(
  characterId: string,
  stickerId: string,
  fields: Partial<Pick<CharacterBinding, 'inferred' | 'manual'>> = {},
): CharacterBinding {
  const inferred = fields.inferred ?? false
  const manual = fields.manual ?? null
  return {
    characterId,
    stickerId,
    inferred,
    manual,
    linked: manual === 'include' || (manual === null && inferred),
  }
}
