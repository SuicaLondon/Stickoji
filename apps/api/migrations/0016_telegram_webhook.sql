CREATE TABLE telegram_bot_state (
  key text PRIMARY KEY,
  owner text NOT NULL,
  value text NOT NULL,
  expires_at timestamptz NOT NULL
);
--> statement-breakpoint
CREATE INDEX telegram_bot_state_owner ON telegram_bot_state (owner, expires_at);
--> statement-breakpoint
CREATE INDEX telegram_bot_state_expiry ON telegram_bot_state (expires_at);
--> statement-breakpoint
CREATE TABLE telegram_updates (
  id bigint PRIMARY KEY,
  inline_sender text,
  waiting_sender text,
  busy_sender text UNIQUE,
  received_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX telegram_latest_inline ON telegram_updates (inline_sender, id DESC)
  WHERE inline_sender IS NOT NULL;
--> statement-breakpoint
CREATE INDEX telegram_waiting_private ON telegram_updates (waiting_sender, id)
  WHERE waiting_sender IS NOT NULL;
--> statement-breakpoint
CREATE INDEX telegram_update_expiry ON telegram_updates (received_at);
