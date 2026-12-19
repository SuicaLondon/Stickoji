ALTER TABLE jobs
  DROP CONSTRAINT jobs_state_check,
  ADD CONSTRAINT jobs_state_check CHECK (state IN ('queued','running','paused','held','failed','review','completed')),
  ADD COLUMN base_revision uuid,
  ADD COLUMN proposal jsonb,
  ADD COLUMN decision text CHECK (decision IN ('keep','accept','merge')),
  ADD COLUMN result_revision uuid,
  ADD FOREIGN KEY (sticker_id, base_revision) REFERENCES revisions(sticker_id, id),
  ADD FOREIGN KEY (sticker_id, result_revision) REFERENCES revisions(sticker_id, id),
  ADD CHECK (state <> 'review' OR
    (proposal IS NOT NULL AND base_revision IS NOT NULL AND decision IS NULL AND stage = 'embedding'));
