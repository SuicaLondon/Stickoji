ALTER TABLE sticker_sets ADD COLUMN telegram_short_name text UNIQUE;
ALTER TABLE stickers ADD COLUMN analysis_blocked boolean NOT NULL DEFAULT false;
ALTER TABLE previews ADD COLUMN telegram_set jsonb;
CREATE TABLE telegram_sticker_files (
  file_unique_id text PRIMARY KEY,
  file_id text NOT NULL,
  sticker_id uuid NOT NULL REFERENCES stickers
);
