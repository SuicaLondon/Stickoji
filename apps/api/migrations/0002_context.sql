ALTER TABLE collections ADD COLUMN context text NOT NULL DEFAULT '';
ALTER TABLE sticker_sets
  ADD COLUMN context text NOT NULL DEFAULT '',
  ADD COLUMN context_source text NOT NULL DEFAULT 'pending'
    CHECK (context_source IN ('pending', 'auto', 'manual'));
