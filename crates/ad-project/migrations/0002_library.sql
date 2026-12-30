CREATE TABLE source (
  id TEXT PRIMARY KEY,
  path TEXT NOT NULL UNIQUE,
  sha256 TEXT NOT NULL,
  format TEXT NOT NULL,
  sample_rate INTEGER NOT NULL,
  channels INTEGER NOT NULL CHECK (channels IN (1,2)),
  frames INTEGER NOT NULL,
  origin TEXT NOT NULL CHECK (origin IN ('import','procedural','ai')),
  original_filename TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE generation (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('procedural','ai')),
  recipe_json TEXT NOT NULL,
  seed INTEGER,
  engine_version INTEGER,
  provider_id TEXT,
  model_id TEXT,
  prompt TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE asset (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES source(id),
  generation_id TEXT REFERENCES generation(id),
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('sfx','music','other')),
  category TEXT NOT NULL DEFAULT '',
  favourite INTEGER NOT NULL DEFAULT 0,
  edits_json TEXT NOT NULL DEFAULT '[]',
  loop_start INTEGER,
  loop_end INTEGER,
  licence TEXT NOT NULL DEFAULT '',
  attribution TEXT NOT NULL DEFAULT '',
  licence_url TEXT NOT NULL DEFAULT '',
  terms_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX asset_source ON asset(source_id);

CREATE TABLE tag (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE);
CREATE TABLE asset_tag (
  asset_id TEXT NOT NULL REFERENCES asset(id) ON DELETE CASCADE,
  tag_id INTEGER NOT NULL REFERENCES tag(id) ON DELETE CASCADE,
  PRIMARY KEY (asset_id, tag_id));
CREATE TABLE collection (id TEXT PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE collection_asset (
  collection_id TEXT NOT NULL REFERENCES collection(id) ON DELETE CASCADE,
  asset_id TEXT NOT NULL REFERENCES asset(id) ON DELETE CASCADE,
  PRIMARY KEY (collection_id, asset_id));

CREATE TABLE export_record (
  id TEXT PRIMARY KEY,
  subject_type TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  settings_json TEXT NOT NULL,
  path TEXT NOT NULL,
  status TEXT NOT NULL,
  error TEXT,
  created_at TEXT NOT NULL);
