ALTER TABLE settings ADD COLUMN daily_search_limit integer NOT NULL DEFAULT 5
  CHECK (daily_search_limit BETWEEN 0 AND 1000);

CREATE TABLE private_search_turns (
  update_id bigint PRIMARY KEY,
  telegram_user_id bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX private_search_turns_by_user ON private_search_turns (telegram_user_id, created_at);
