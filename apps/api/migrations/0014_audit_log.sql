ALTER TABLE dashboard_sessions ADD COLUMN display_name text;
--> statement-breakpoint
CREATE TABLE audit_log (
  id bigserial PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  source text NOT NULL CHECK (source IN ('dashboard', 'telegram', 'local')),
  actor_id bigint,
  display_name text,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text,
  outcome text NOT NULL CHECK (outcome IN ('success', 'skipped', 'denied', 'failed')),
  changes jsonb NOT NULL,
  CHECK ((source = 'local') = (actor_id IS NULL))
);
--> statement-breakpoint
CREATE INDEX audit_log_target ON audit_log (target_id, id DESC);
--> statement-breakpoint
CREATE INDEX audit_log_actor ON audit_log (actor_id, id DESC);
