CREATE TABLE administrators (
  telegram_user_id bigint PRIMARY KEY CHECK (telegram_user_id > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE dashboard_sessions (
  token_hash text PRIMARY KEY,
  telegram_user_id bigint NOT NULL CHECK (telegram_user_id > 0),
  expires_at timestamptz NOT NULL
);
