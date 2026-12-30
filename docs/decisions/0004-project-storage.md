# ADR-0004: Project directory with SQLite and immutable sources

Status: Proposed.

**Decision.** One folder per project: audio files plus `project.db`. Sources are never modified; edits and arrangements are database rows; caches are disposable. See [storage](../architecture/storage.md).

**Alternatives.** JSON files only (easy to diff, weak for search and transactions). One central database (projects not portable). Audio as database blobs (large, opaque).

**Consequences.** Projects do not merge well in version control. Local filesystems only.
