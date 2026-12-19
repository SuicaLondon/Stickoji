CREATE TABLE characters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (btrim(name) <> ''),
  aliases text[] NOT NULL DEFAULT '{}',
  species text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  visual_features text NOT NULL DEFAULT '',
  avatar_sticker_id uuid REFERENCES stickers ON DELETE SET NULL
);
CREATE UNIQUE INDEX character_name ON characters (lower(normalize(name, NFKC)));
CREATE TABLE collection_characters (
  collection_id uuid REFERENCES collections ON DELETE CASCADE NOT NULL,
  character_id uuid REFERENCES characters ON DELETE CASCADE NOT NULL,
  PRIMARY KEY (collection_id, character_id)
);
CREATE INDEX collections_by_character ON collection_characters(character_id);
CREATE TABLE character_references (
  character_id uuid REFERENCES characters ON DELETE CASCADE NOT NULL,
  sticker_id uuid REFERENCES stickers ON DELETE CASCADE NOT NULL,
  PRIMARY KEY (character_id, sticker_id)
);
CREATE TABLE sticker_characters (
  sticker_id uuid REFERENCES stickers ON DELETE CASCADE NOT NULL,
  character_id uuid REFERENCES characters ON DELETE CASCADE NOT NULL,
  inferred boolean NOT NULL DEFAULT false,
  manual text CHECK (manual IN ('include','exclude')),
  PRIMARY KEY (sticker_id, character_id)
);
CREATE INDEX stickers_by_character ON sticker_characters(character_id, sticker_id);
CREATE TABLE character_reviews (
  revision_id uuid PRIMARY KEY REFERENCES revisions ON DELETE CASCADE
);
ALTER TABLE jobs ADD COLUMN use_character_images boolean NOT NULL DEFAULT false;
