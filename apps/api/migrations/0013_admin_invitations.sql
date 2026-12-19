ALTER TABLE administrators ADD COLUMN grant_id uuid NOT NULL DEFAULT gen_random_uuid();
--> statement-breakpoint
CREATE TABLE admin_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '24 hours'
);
