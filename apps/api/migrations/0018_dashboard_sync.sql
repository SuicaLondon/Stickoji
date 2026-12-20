-- Existing rows are included in the initial snapshot. Stamp later writes with
-- the full transaction ID so readers can resume at the oldest open transaction.
-- Send the DDL together to avoid holding locks over multiple network round trips.
-- Take locks in enqueue order and fail quickly if another writer is active.
SET LOCAL lock_timeout = '2s';
ALTER TABLE stickers ADD COLUMN sync_xid bigint NOT NULL DEFAULT 0;
ALTER TABLE jobs ADD COLUMN sync_xid bigint NOT NULL DEFAULT 0;

CREATE INDEX jobs_by_sync_xid ON jobs (sync_xid);

CREATE INDEX stickers_by_sync_xid ON stickers (sync_xid);

CREATE INDEX telegram_files_by_sticker ON telegram_sticker_files (sticker_id);

-- A recent claim still counts after the hosted job has completed.
CREATE INDEX hosted_jobs_by_lease ON jobs (lease_until) WHERE hosted AND lease_until IS NOT NULL;

CREATE INDEX hosted_pending_jobs ON jobs (state, available_at)
  WHERE hosted AND state IN ('queued', 'running');

CREATE FUNCTION stamp_dashboard_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.sync_xid := pg_current_xact_id()::text::bigint;
  RETURN NEW;
END $$;

CREATE TRIGGER stamp_job_change BEFORE INSERT OR UPDATE ON jobs
  FOR EACH ROW EXECUTE FUNCTION stamp_dashboard_change();

CREATE TRIGGER stamp_sticker_change BEFORE INSERT OR UPDATE ON stickers
  FOR EACH ROW EXECUTE FUNCTION stamp_dashboard_change();

-- Moving a Telegram file can change the availability of both stickers.
CREATE FUNCTION touch_telegram_stickers() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  write_xid bigint := pg_current_xact_id()::text::bigint;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.sticker_id = NEW.sticker_id THEN
    RETURN NULL;
  END IF;
  UPDATE stickers SET sync_xid = write_xid
  WHERE id IN (OLD.sticker_id, NEW.sticker_id) AND sync_xid <> write_xid;
  RETURN NULL;
END $$;

CREATE TRIGGER telegram_sticker_change AFTER INSERT OR UPDATE OF sticker_id OR DELETE ON telegram_sticker_files
  FOR EACH ROW EXECUTE FUNCTION touch_telegram_stickers();

-- A deleted row cannot appear in a delta. Record one reset per affected list.
CREATE TABLE dashboard_sync_resets (
  resource text PRIMARY KEY CHECK (resource IN ('jobs', 'stickers')),
  sync_xid bigint NOT NULL
);

CREATE FUNCTION reset_dashboard_list() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO dashboard_sync_resets (resource, sync_xid)
  VALUES (TG_ARGV[0], pg_current_xact_id()::text::bigint)
  ON CONFLICT (resource) DO UPDATE SET sync_xid = EXCLUDED.sync_xid;
  RETURN NULL;
END $$;

CREATE TRIGGER reset_jobs AFTER DELETE OR TRUNCATE ON jobs
  FOR EACH STATEMENT EXECUTE FUNCTION reset_dashboard_list('jobs');

CREATE TRIGGER reset_stickers AFTER DELETE OR TRUNCATE ON stickers
  FOR EACH STATEMENT EXECUTE FUNCTION reset_dashboard_list('stickers');

CREATE TRIGGER reset_telegram_stickers AFTER TRUNCATE ON telegram_sticker_files
  FOR EACH STATEMENT EXECUTE FUNCTION reset_dashboard_list('stickers');
