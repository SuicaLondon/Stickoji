CREATE TABLE collection_subscriptions (
  telegram_user_id bigint NOT NULL,
  collection_id uuid NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (telegram_user_id, collection_id)
);
