CREATE TABLE openai_keys (
  id uuid PRIMARY KEY,
  encrypted text,
  suffix text NOT NULL CHECK (length(suffix) = 4),
  priority integer NOT NULL CHECK (priority >= 0),
  enabled boolean NOT NULL,
  deleted_at timestamptz,
  last_error text CHECK (last_error IN ('invalid', 'quota', 'rate-limit', 'uncertain', 'rejected', 'unavailable')),
  last_error_at timestamptz,
  CHECK ((last_error IS NULL) = (last_error_at IS NULL)),
  CHECK ((deleted_at IS NULL) = (encrypted IS NOT NULL)),
  CHECK (deleted_at IS NULL OR NOT enabled)
);
--> statement-breakpoint
-- Older events have no attribution. Runtime IDs are a managed UUID or 'environment'.
ALTER TABLE usage_events ADD COLUMN key_id text;
--> statement-breakpoint
CREATE INDEX usage_by_key ON usage_events (key_id);
