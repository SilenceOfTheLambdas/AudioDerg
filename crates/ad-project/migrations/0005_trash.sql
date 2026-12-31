-- What a deleted sound was taken out of, so that restoring can put it back.
CREATE TABLE removed_use (
  asset_id TEXT PRIMARY KEY REFERENCES asset (id) ON DELETE CASCADE,
  json TEXT NOT NULL
);
