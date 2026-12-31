# Project storage and database schema

Status: proposed.

## Directory

```text
MyGame.adproj/
├─ project.json        # format version, project id, name
├─ project.db          # SQLite: all metadata, arrangements, recipes
├─ sources/            # immutable audio: imports and generated renders
├─ exports/            # default export destination
├─ presets/            # user presets (JSON)
├─ trash/              # deleted sources
├─ backups/            # database copies taken before migrations
└─ cache/              # peaks and edit renders; safe to delete
```

Stored paths are relative with `/` separators. Source files are named by asset ID, written once and never modified. Arrangements live in the database, not a separate folder.

App-level data follows XDG: settings and recent projects in the config directory, the error log (`errors.log`) is kept with them.

## Saves and overlapping edits

Each open project has a temporary session ID. It changes even when reopening the same folder. The UI captures it when queueing work. The desktop checks it while holding the project lock for arrangement, soundscape, description, waveform, import, export and checkpoint operations. A late reply from a previous session cannot advance the current edit history. This requires no database migration.

The UI queues waveform operations by asset ID. It reads the edit list and loop points when each operation reaches the front, then updates the asset and undo history after a successful write. Undo, redo and split use the same queue. A failed edit leaves the last committed version intact.

Arrangement, soundscape and description saves write whole snapshots. The latest failed snapshot remains available for an explicit retry while the project is open. A crash or forced shutdown can still lose changes that have yet to reach storage.

## Schema

The `ai` values and provider columns below exist in released migrations and are unused: AI generation was dropped (D8). The schema arrives by migration as features need it. Migration 1 (Milestone 1) creates `setting (key, value)`; migration 2 (Milestone 3) adds the source, generation, asset, tag, collection and export tables. Migration 3 (Milestone 5) adds `song (id = 1, json)`: the project's one arrangement with its patterns, stored as a single versionless JSON document that new fields default into. It is validated on every save. Migration 4 (the redesign) adds `scene (id = 1, json)`: the project's one soundscape, stored the same way. Migration 5 adds `removed_use (asset_id, json)`: the clips and pads a deleted sound was taken out of, so restoring it can put them back where there is still room. Migration 6 adds `draft (key, json)`: the unsaved Sound graph and Synth variation parents, so they survive a restart (at most 1 MB each). Migration 7 adds `asset.revision` and `asset_version`: what a sound was before it was saved over (source, recipe, edits and loop points). Saving over a sound writes a new source file, repoints the asset and refits its clips in one transaction; restoring a version does the same with the old source, so nothing is lost either way. The separate `arrangement`, `track` and `clip` tables below were the earlier design and are **not** created; they would be worth it only for several arrangements per project or queries across clips.

IDs are UUIDv7 text; times are UTC ISO-8601.

```sql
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
  recipe_json TEXT NOT NULL,          -- recipe or requested settings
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
  category TEXT,
  favourite INTEGER NOT NULL DEFAULT 0,
  edits_json TEXT NOT NULL DEFAULT '[]',
  loop_start INTEGER,
  loop_end INTEGER,
  licence TEXT,
  attribution TEXT,
  licence_url TEXT,
  terms_note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE tag (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE);
CREATE TABLE asset_tag (
  asset_id TEXT REFERENCES asset(id) ON DELETE CASCADE,
  tag_id INTEGER REFERENCES tag(id) ON DELETE CASCADE,
  PRIMARY KEY (asset_id, tag_id));
CREATE TABLE collection (id TEXT PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE collection_asset (
  collection_id TEXT REFERENCES collection(id) ON DELETE CASCADE,
  asset_id TEXT REFERENCES asset(id) ON DELETE CASCADE,
  PRIMARY KEY (collection_id, asset_id));

CREATE TABLE arrangement (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, sample_rate INTEGER NOT NULL,
  tempo_bpm REAL NOT NULL, ts_num INTEGER NOT NULL, ts_den INTEGER NOT NULL,
  musical_key TEXT, master_gain_db REAL NOT NULL,
  loop_start INTEGER, loop_end INTEGER);
CREATE TABLE track (
  id TEXT PRIMARY KEY,
  arrangement_id TEXT NOT NULL REFERENCES arrangement(id) ON DELETE CASCADE,
  position INTEGER NOT NULL, name TEXT NOT NULL, color TEXT NOT NULL,
  gain_db REAL NOT NULL, pan REAL NOT NULL, mute INTEGER NOT NULL, solo INTEGER NOT NULL);
CREATE TABLE clip (
  id TEXT PRIMARY KEY,
  track_id TEXT NOT NULL REFERENCES track(id) ON DELETE CASCADE,
  asset_id TEXT NOT NULL REFERENCES asset(id),
  start_frame INTEGER NOT NULL, source_in INTEGER NOT NULL, length INTEGER NOT NULL,
  gain_db REAL NOT NULL, fade_in INTEGER NOT NULL, fade_out INTEGER NOT NULL);

CREATE TABLE export_record (
  id TEXT PRIMARY KEY, subject_type TEXT NOT NULL, subject_id TEXT NOT NULL,
  settings_json TEXT NOT NULL, path TEXT NOT NULL, status TEXT NOT NULL,
  error TEXT, created_at TEXT NOT NULL);
```

Schema version is `PRAGMA user_version`. Indexes are added on foreign keys and search columns.

## Safety

- `foreign_keys=ON`, `journal_mode=WAL`, every operation in a transaction.
- Files: write temporary → fsync → rename → commit the database row. Orphan files found at open are offered for recovery, not deleted.
- Before migrating, copy the database with SQLite's backup API into `backups/`.
- A project from a newer app version is refused, not altered.
- A lock file prevents two instances writing.
- On open, check that sources exist; hashes are verified on demand and when relinking.

## Portability

Copying the whole directory moves the project. 
