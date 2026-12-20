import { sql } from 'drizzle-orm'
import {
  bigint,
  boolean,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
  vector,
} from 'drizzle-orm/pg-core'
import type { TelegramImportReceipt } from '../catalog/telegram-contract.js'
import type { TelegramSnapshot } from '../catalog/telegram-source.js'
import type { Analysis } from '../contracts/inference.js'
import { auditSources, auditOutcomes, type AuditChanges } from '../contracts/audit.js'
import { keyErrorCodes } from '../contracts/openai-keys.js'

// Query mappings for the existing SQL migrations, which own constraints and indexes.
const id = () => uuid().primaryKey().defaultRandom()
const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow()
const named = () => ({
  id: id(),
  name: text().notNull(),
  context: text().notNull().default(''),
})

export const collections = pgTable('collections', named())
export const collectionSubscriptions = pgTable(
  'collection_subscriptions',
  {
    telegram_user_id: bigint({ mode: 'bigint' }).notNull(),
    collection_id: uuid()
      .notNull()
      .references(() => collections.id, { onDelete: 'cascade' }),
    created_at: createdAt(),
  },
  (table) => [primaryKey({ columns: [table.telegram_user_id, table.collection_id] })],
)
export const stickerSets = pgTable('sticker_sets', {
  ...named(),
  telegram_short_name: text().unique(),
  context_source: text({ enum: ['pending', 'auto', 'manual'] })
    .notNull()
    .default('pending'),
})
export const stickers = pgTable('stickers', {
  id: id(),
  sync_xid: bigint({ mode: 'number' }).notNull().default(0),
  digest: text().notNull(),
  format: text().notNull(),
  moving: boolean().notNull(),
  manual_tags: text().array().notNull().default([]),
  active_revision: uuid(),
})
export const setStickers = pgTable('set_stickers', {
  set_id: uuid().notNull(),
  sticker_id: uuid().notNull(),
})
export const telegramStickerFiles = pgTable('telegram_sticker_files', {
  file_unique_id: text().primaryKey(),
  file_id: text().notNull(),
  sticker_id: uuid()
    .notNull()
    .references(() => stickers.id),
})
export const collectionSets = pgTable('collection_sets', {
  collection_id: uuid().notNull(),
  set_id: uuid().notNull(),
})
export const overrides = pgTable('overrides', {
  collection_id: uuid().notNull(),
  sticker_id: uuid().notNull(),
  mode: text({ enum: ['include', 'exclude'] }).notNull(),
})
export const previews = pgTable('previews', {
  id: id(),
  items: jsonb().notNull(),
  telegram_set: jsonb().$type<TelegramSnapshot>(),
  confirmation: jsonb().$type<TelegramImportReceipt>(),
  created_at: createdAt(),
})
export const revisions = pgTable('revisions', {
  id: id(),
  sticker_id: uuid().notNull(),
  created_at: createdAt(),
  model: text().notNull(),
  prompt_version: text().notNull(),
  data: jsonb().$type<Analysis>().notNull(),
  embedding: vector({ dimensions: 256 }).notNull(),
  embedding_model: text().notNull(),
})
export const settings = pgTable('settings', {
  singleton: boolean().primaryKey().default(true),
  budget: integer().notNull().default(1000000),
  tool_limit: integer().notNull().default(5),
  daily_search_limit: integer().notNull().default(5),
})
export const privateSearchTurns = pgTable('private_search_turns', {
  update_id: bigint({ mode: 'bigint' }).primaryKey(),
  telegram_user_id: bigint({ mode: 'bigint' }).notNull(),
  created_at: createdAt(),
})
export const telegramBotState = pgTable('telegram_bot_state', {
  key: text().primaryKey(),
  owner: text().notNull(),
  value: text().notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
})
export const telegramUpdates = pgTable('telegram_updates', {
  id: bigint({ mode: 'number' }).primaryKey(),
  inlineSender: text('inline_sender'),
  waitingSender: text('waiting_sender'),
  busySender: text('busy_sender').unique(),
  receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
})
export const jobs = pgTable('jobs', {
  id: id(),
  sync_xid: bigint({ mode: 'number' }).notNull().default(0),
  hosted: boolean().notNull().default(false),
  sticker_id: uuid().notNull(),
  created_at: createdAt(),
  stage: text({ enum: ['analysis', 'embedding'] })
    .notNull()
    .default('analysis'),
  state: text({ enum: ['queued', 'running', 'paused', 'held', 'failed', 'review', 'completed'] })
    .notNull()
    .default('queued'),
  available_at: createdAt(),
  lease_until: timestamp({ withTimezone: true }),
  attempts: integer().notNull().default(0),
  attempt_id: uuid(),
  error: text(),
  base_revision: uuid(),
  proposal: jsonb().$type<Analysis>(),
  decision: text({ enum: ['keep', 'accept', 'merge'] }),
  result_revision: uuid(),
  draft: jsonb().$type<Analysis>(),
  model: text(),
  prompt_version: text(),
})
export const dashboardSyncResets = pgTable('dashboard_sync_resets', {
  resource: text({ enum: ['jobs', 'stickers'] }).primaryKey(),
  sync_xid: bigint({ mode: 'number' }).notNull(),
})
export const openAIKeys = pgTable('openai_keys', {
  id: uuid().primaryKey(),
  encrypted: text(),
  suffix: text().notNull(),
  priority: integer().notNull(),
  enabled: boolean().notNull(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  lastError: text('last_error', { enum: keyErrorCodes }),
  lastErrorAt: timestamp('last_error_at', { withTimezone: true }),
})
export const usageEvents = pgTable('usage_events', {
  id: id(),
  created_at: createdAt(),
  job_id: uuid(),
  key_id: text(),
  operation: text({ enum: ['analysis', 'embedding', 'query', 'agent'] }).notNull(),
  model: text().notNull(),
  outcome: text({ enum: ['pending', 'success', 'failed', 'uncertain'] })
    .notNull()
    .default('pending'),
  input_tokens: integer(),
  output_tokens: integer(),
  latency_ms: integer(),
  reserved: integer().notNull().default(0),
  cost: integer(),
  held: boolean().notNull().default(false),
})

export const characters = pgTable('characters', {
  id: id(),
  name: text().notNull(),
  aliases: text().array().notNull().default([]),
  species: text().notNull().default(''),
  description: text().notNull().default(''),
  visualFeatures: text('visual_features').notNull().default(''),
  avatarStickerId: uuid('avatar_sticker_id').references(() => stickers.id, {
    onDelete: 'set null',
  }),
})
export const characterVariants = pgTable('character_variants', {
  id: id(),
  characterId: uuid('character_id')
    .notNull()
    .references(() => characters.id, { onDelete: 'cascade' }),
  name: text().notNull(),
  aliases: text().array().notNull().default([]),
  visualFeatures: text('visual_features').notNull(),
  costume: boolean().notNull().default(false),
  avatarStickerId: uuid('avatar_sticker_id').references(() => stickers.id, {
    onDelete: 'set null',
  }),
})
export const collectionCharacters = pgTable(
  'collection_characters',
  {
    collectionId: uuid('collection_id')
      .notNull()
      .references(() => collections.id, { onDelete: 'cascade' }),
    characterId: uuid('character_id')
      .notNull()
      .references(() => characters.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.collectionId, t.characterId] })],
)
export const characterReferences = pgTable(
  'character_references',
  {
    characterId: uuid('character_id')
      .notNull()
      .references(() => characters.id, { onDelete: 'cascade' }),
    stickerId: uuid('sticker_id')
      .notNull()
      .references(() => stickers.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.characterId, t.stickerId] })],
)
export const stickerCharacters = pgTable(
  'sticker_characters',
  {
    stickerId: uuid('sticker_id')
      .notNull()
      .references(() => stickers.id, { onDelete: 'cascade' }),
    characterId: uuid('character_id')
      .notNull()
      .references(() => characters.id, { onDelete: 'cascade' }),
    inferredVariantId: uuid('inferred_variant_id'),
    manualVariantId: uuid('manual_variant_id'),
    inferred: boolean().notNull().default(false),
    manual: text({ enum: ['include', 'exclude'] }),
  },
  (t) => [primaryKey({ columns: [t.stickerId, t.characterId] })],
)
export const characterReviews = pgTable('character_reviews', {
  revisionId: uuid('revision_id')
    .primaryKey()
    .references(() => revisions.id, { onDelete: 'cascade' }),
})

export const administrators = pgTable('administrators', {
  telegram_user_id: bigint({ mode: 'bigint' }).primaryKey(),
  grant_id: uuid().notNull().defaultRandom(),
  created_at: createdAt(),
})

export const adminInvitations = pgTable('admin_invitations', {
  id: id(),
  token_hash: text().notNull().unique(),
  expires_at: timestamp({ withTimezone: true })
    .notNull()
    .default(sql`now() + interval '24 hours'`),
})

export const dashboardSessions = pgTable('dashboard_sessions', {
  token_hash: text().primaryKey(),
  telegram_user_id: bigint({ mode: 'bigint' }).notNull(),
  display_name: text(),
  expires_at: timestamp({ withTimezone: true }).notNull(),
})

// Targets are snapshots. Removing a profile or a grant must preserve its history.
export const auditLog = pgTable('audit_log', {
  id: bigint({ mode: 'bigint' })
    .primaryKey()
    .default(sql`nextval('audit_log_id_seq')`),
  occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
  source: text({ enum: auditSources }).notNull(),
  actorId: bigint('actor_id', { mode: 'bigint' }),
  displayName: text('display_name'),
  action: text().notNull(),
  targetType: text('target_type').notNull(),
  targetId: text('target_id'),
  outcome: text({ enum: auditOutcomes }).notNull(),
  changes: jsonb().$type<AuditChanges>().notNull(),
})
