CREATE EXTENSION IF NOT EXISTS vector;
CREATE TABLE collections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE
);
CREATE TABLE sticker_sets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE
);
CREATE TABLE stickers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  digest text NOT NULL UNIQUE,
  format text NOT NULL,
  moving boolean NOT NULL,
  manual_tags text[] NOT NULL DEFAULT '{}',
  active_revision uuid
);
CREATE TABLE set_stickers (
  set_id uuid REFERENCES sticker_sets NOT NULL,
  sticker_id uuid REFERENCES stickers NOT NULL,
  PRIMARY KEY (set_id, sticker_id)
);
CREATE TABLE collection_sets (
  collection_id uuid REFERENCES collections NOT NULL,
  set_id uuid REFERENCES sticker_sets NOT NULL,
  PRIMARY KEY (collection_id, set_id)
);
CREATE TABLE overrides (
  collection_id uuid REFERENCES collections NOT NULL,
  sticker_id uuid REFERENCES stickers NOT NULL,
  mode text NOT NULL CHECK (mode IN ('include','exclude')),
  PRIMARY KEY (collection_id, sticker_id)
);
CREATE TABLE previews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  items jsonb NOT NULL,
  confirmation jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
