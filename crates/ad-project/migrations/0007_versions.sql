-- A saved sound can be saved over. What it was before stays here, and its
-- source file stays in `sources`, so that it can be brought back.
ALTER TABLE asset ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;
CREATE TABLE asset_version (
  asset_id TEXT NOT NULL REFERENCES asset (id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  source_id TEXT NOT NULL REFERENCES source (id),
  generation_id TEXT REFERENCES generation (id),
  edits_json TEXT NOT NULL,
  loop_start INTEGER,
  loop_end INTEGER,
  replaced_at TEXT NOT NULL,
  PRIMARY KEY (asset_id, revision)
);
