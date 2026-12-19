CREATE TABLE character_variants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  character_id uuid NOT NULL REFERENCES characters ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  aliases text[] NOT NULL DEFAULT '{}',
  visual_features text NOT NULL,
  costume boolean NOT NULL DEFAULT false,
  avatar_sticker_id uuid REFERENCES stickers ON DELETE SET NULL,
  UNIQUE (character_id, id)
);
CREATE UNIQUE INDEX variant_name ON character_variants (character_id, lower(normalize(name, NFKC)));

ALTER TABLE sticker_characters
  ADD COLUMN inferred_variant_id uuid,
  ADD COLUMN manual_variant_id uuid,
  ADD FOREIGN KEY (character_id, inferred_variant_id)
    REFERENCES character_variants (character_id, id) ON DELETE SET NULL (inferred_variant_id),
  ADD FOREIGN KEY (character_id, manual_variant_id)
    REFERENCES character_variants (character_id, id) ON DELETE SET NULL (manual_variant_id);
