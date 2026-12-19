CREATE TABLE revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sticker_id uuid NOT NULL REFERENCES stickers(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  model text NOT NULL,
  prompt_version text NOT NULL,
  data jsonb NOT NULL,
  embedding vector(256) NOT NULL,
  embedding_model text NOT NULL,
  UNIQUE (sticker_id, id)
);
ALTER TABLE stickers ADD FOREIGN KEY (id, active_revision) REFERENCES revisions(sticker_id, id);

CREATE TABLE settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  budget integer NOT NULL DEFAULT 1000000 CHECK (budget >= 0),
  tool_limit integer NOT NULL DEFAULT 5 CHECK (tool_limit > 0)
);
INSERT INTO settings DEFAULT VALUES;

CREATE TABLE jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sticker_id uuid NOT NULL REFERENCES stickers(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  stage text NOT NULL DEFAULT 'analysis' CHECK (stage IN ('analysis','embedding')),
  state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','running','paused','held','failed','completed')),
  available_at timestamptz NOT NULL DEFAULT now(),
  lease_until timestamptz,
  attempts integer NOT NULL DEFAULT 0,
  attempt_id uuid,
  error text,
  draft jsonb,
  model text,
  prompt_version text
);
CREATE UNIQUE INDEX one_open_job ON jobs(sticker_id) WHERE state <> 'completed';
CREATE INDEX pending_jobs ON jobs(available_at) WHERE state IN ('queued','paused');

CREATE TABLE usage_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  job_id uuid REFERENCES jobs(id),
  operation text NOT NULL,
  model text NOT NULL,
  outcome text NOT NULL DEFAULT 'pending',
  input_tokens integer,
  output_tokens integer,
  latency_ms integer,
  reserved integer NOT NULL DEFAULT 0,
  cost integer,
  held boolean NOT NULL DEFAULT false
);
CREATE INDEX usage_by_date ON usage_events(created_at);
