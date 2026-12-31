use std::fs::{self, File, OpenOptions, TryLockError};
use std::path::{Path, PathBuf};
use std::time::Duration;

use ad_core::{AppError, ErrorCode, PROJECT_EXTENSION, ProjectInfo, Result};
use rusqlite::{Connection, OpenFlags, OptionalExtension, backup::Backup};
use rusqlite_migration::{M, Migrations};
use serde::{Deserialize, Serialize};

use crate::fsutil::{io_error, write_json};

const MANIFEST: &str = "project.json";
const DATABASE: &str = "project.db";
const LOCK: &str = "project.lock";
const FORMAT_VERSION: u32 = 1;
const DIRECTORIES: [&str; 6] = ["sources", "exports", "presets", "trash", "backups", "cache"];

/// Append only. Released migrations are never edited.
const MIGRATIONS: &[M<'static>] = &[
    M::up("CREATE TABLE setting (key TEXT PRIMARY KEY, value TEXT NOT NULL);"),
    M::up(include_str!("../migrations/0002_library.sql")),
    M::up(include_str!("../migrations/0003_song.sql")),
    M::up(include_str!("../migrations/0004_scene.sql")),
    M::up(include_str!("../migrations/0005_trash.sql")),
    M::up(include_str!("../migrations/0006_draft.sql")),
    M::up(include_str!("../migrations/0007_versions.sql")),
];

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Manifest {
    format_version: u32,
    id: String,
    name: String,
    created_at: String,
}

/// An open project. Dropping it releases the lock.
#[derive(Debug)]
pub struct Project {
    pub(crate) dir: PathBuf,
    manifest: Manifest,
    session_id: String,
    pub(crate) db: Connection,
    _lock: File,
}

pub(crate) fn database_error(error: impl ToString) -> AppError {
    AppError::new(
        ErrorCode::Database,
        "The project database reported an error.",
    )
    .detail(error)
}

fn damaged(what: &str, error: impl ToString) -> AppError {
    AppError::new(ErrorCode::ProjectDamaged, what).detail(error)
}

fn valid_name(name: &str) -> Result<&str> {
    let name = name.trim();
    let bad = name.is_empty()
        || name.len() > 100
        || name.starts_with('.')
        || name
            .chars()
            .any(|c| c.is_control() || r#"/\:*?"<>|"#.contains(c));
    if bad {
        return Err(AppError::new(
            ErrorCode::InvalidInput,
            r#"Use 1 to 100 characters, not starting with a dot and without / \ : * ? " < > |"#,
        ));
    }
    Ok(name)
}

/// Held for as long as the project is open. The kernel drops it if we crash,
/// so there are no stale lock files to clean up.
fn lock(dir: &Path) -> Result<File> {
    let path = dir.join(LOCK);
    let file = OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(&path)
        .map_err(|e| io_error("lock", &path, e))?;
    match file.try_lock() {
        Ok(()) => Ok(file),
        Err(TryLockError::WouldBlock) => Err(AppError::new(
            ErrorCode::ProjectLocked,
            "This project is already open in another window.",
        )),
        Err(TryLockError::Error(e)) => Err(io_error("lock", &path, e)),
    }
}

fn open_database(dir: &Path, flags: OpenFlags) -> Result<Connection> {
    let db = Connection::open_with_flags(dir.join(DATABASE), flags).map_err(database_error)?;
    db.busy_timeout(Duration::from_secs(5))
        .map_err(database_error)?;
    db.pragma_update(None, "foreign_keys", true)
        .map_err(database_error)?;
    // Also the first real read, so a file that is not a database fails here.
    db.pragma_update(None, "journal_mode", "WAL")
        .map_err(|e| damaged("The project database cannot be read.", e))?;
    Ok(db)
}

/// Bring the schema up to date, keeping a copy of the database first.
fn migrate(db: &mut Connection, dir: &Path) -> Result<()> {
    let version: u32 = db
        .pragma_query_value(None, "user_version", |row| row.get(0))
        .map_err(database_error)?;
    let latest = MIGRATIONS.len() as u32;
    if version > latest {
        return Err(AppError::new(
            ErrorCode::ProjectTooNew,
            "This project was saved by a newer version of AudioDerg.",
        ));
    }
    if version > 0 && version < latest {
        let target = dir.join("backups").join(format!("project-v{version}.db"));
        let mut copy = Connection::open(&target).map_err(database_error)?;
        Backup::new(db, &mut copy)
            .and_then(|b| b.run_to_completion(64, Duration::ZERO, None))
            .map_err(database_error)?;
    }
    Migrations::from_slice(MIGRATIONS)
        .to_latest(db)
        .map_err(database_error)
}

/// Copy a folder's files and subfolders. Links are left behind.
fn copy_files(from: &Path, to: &Path) -> Result<()> {
    fs::create_dir_all(to).map_err(|e| io_error("create", to, e))?;
    let entries = match fs::read_dir(from) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(io_error("read", from, e)),
    };
    for entry in entries {
        let entry = entry.map_err(|e| io_error("read", from, e))?;
        let (source, target) = (entry.path(), to.join(entry.file_name()));
        let kind = entry
            .file_type()
            .map_err(|e| io_error("read", &source, e))?;
        if kind.is_dir() {
            copy_files(&source, &target)?;
        } else if kind.is_file() {
            fs::copy(&source, &target).map_err(|e| io_error("copy", &source, e))?;
        }
    }
    Ok(())
}

impl Project {
    /// Create `<parent>/<name>.adproj`. Never writes into an existing folder.
    pub fn create(parent: &Path, name: &str) -> Result<Self> {
        let name = valid_name(name)?;
        if !parent.is_absolute() {
            return Err(AppError::new(
                ErrorCode::InvalidInput,
                "Choose a full folder path for the project.",
            ));
        }
        fs::create_dir_all(parent).map_err(|e| io_error("create", parent, e))?;
        let dir = parent.join(format!("{name}.{PROJECT_EXTENSION}"));
        fs::create_dir(&dir).map_err(|e| match e.kind() {
            std::io::ErrorKind::AlreadyExists => AppError::new(
                ErrorCode::ProjectExists,
                format!("{} already exists.", dir.display()),
            ),
            _ => io_error("create", &dir, e),
        })?;
        for sub in DIRECTORIES {
            let path = dir.join(sub);
            fs::create_dir(&path).map_err(|e| io_error("create", &path, e))?;
        }
        let lock = lock(&dir)?;
        let mut db = open_database(&dir, OpenFlags::default())?;
        migrate(&mut db, &dir)?;
        let id = uuid::Uuid::now_v7().to_string();
        let created_at: String = db
            .query_row("SELECT strftime('%Y-%m-%dT%H:%M:%SZ','now')", [], |r| {
                r.get(0)
            })
            .map_err(database_error)?;
        let manifest = Manifest {
            format_version: FORMAT_VERSION,
            id,
            name: name.to_owned(),
            created_at,
        };
        // Written last: a folder with a manifest is a complete project.
        write_json(&dir.join(MANIFEST), &manifest)?;
        Ok(Self {
            dir,
            manifest,
            db,
            session_id: uuid::Uuid::now_v7().to_string(),
            _lock: lock,
        })
    }

    pub fn open(dir: &Path) -> Result<Self> {
        let manifest_path = dir.join(MANIFEST);
        let text = fs::read_to_string(&manifest_path).map_err(|e| match e.kind() {
            std::io::ErrorKind::NotFound => AppError::new(
                ErrorCode::ProjectNotFound,
                format!("There is no AudioDerg project at {}.", dir.display()),
            ),
            _ => io_error("read", &manifest_path, e),
        })?;
        let manifest: Manifest = serde_json::from_str(&text)
            .map_err(|e| damaged("The project file is not readable.", e))?;
        if manifest.format_version > FORMAT_VERSION {
            return Err(AppError::new(
                ErrorCode::ProjectTooNew,
                "This project was saved by a newer version of AudioDerg.",
            ));
        }
        let lock = lock(dir)?;
        if !dir.join(DATABASE).is_file() {
            return Err(damaged("The project database is missing.", DATABASE));
        }
        // No CREATE flag: a vanished database must not be replaced by an empty one.
        let mut db = open_database(
            dir,
            OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_NO_MUTEX,
        )?;
        let check: String = db
            .pragma_query_value(None, "quick_check", |r| r.get(0))
            .map_err(|e| damaged("The project database cannot be read.", e))?;
        if check != "ok" {
            return Err(damaged("The project database is damaged.", check));
        }
        for sub in DIRECTORIES {
            let path = dir.join(sub);
            fs::create_dir_all(&path).map_err(|e| io_error("create", &path, e))?;
        }
        migrate(&mut db, dir)?;
        Ok(Self {
            dir: dir.to_path_buf(),
            manifest,
            db,
            session_id: uuid::Uuid::now_v7().to_string(),
            _lock: lock,
        })
    }

    /// Copy the whole project to `<parent>/<name>.adproj` and open the copy.
    /// This one is left as it is, and the copy gets an identity of its own.
    pub fn save_copy(&self, parent: &Path, name: &str) -> Result<Self> {
        if parent.starts_with(&self.dir) {
            return Err(AppError::new(
                ErrorCode::InvalidInput,
                "Choose a folder outside this project.",
            ));
        }
        // Creating first refuses an existing folder, so nothing is overwritten.
        let mut copy = Self::create(parent, name)?;
        let filled = (|| {
            for sub in DIRECTORIES {
                // Backups belong to the old database's history.
                if sub != "backups" {
                    copy_files(&self.dir.join(sub), &copy.dir.join(sub))?;
                }
            }
            Backup::new(&self.db, &mut copy.db)
                .and_then(|b| b.run_to_completion(64, Duration::ZERO, None))
                .map_err(database_error)
        })();
        if let Err(e) = filled {
            // Only the folder made above.
            let dir = copy.dir.clone();
            drop(copy);
            let _ = fs::remove_dir_all(dir);
            return Err(e);
        }
        Ok(copy)
    }

    /// Identifies this open handle. Never written to the project.
    pub fn session_id(&self) -> &str {
        &self.session_id
    }

    pub fn name(&self) -> &str {
        &self.manifest.name
    }

    pub fn path(&self) -> &Path {
        &self.dir
    }

    pub fn info(&self) -> Result<ProjectInfo> {
        let description = self
            .db
            .query_row(
                "SELECT value FROM setting WHERE key = 'description'",
                [],
                |r| r.get(0),
            )
            .optional()
            .map_err(database_error)?
            .unwrap_or_default();
        Ok(ProjectInfo {
            id: self.manifest.id.clone(),
            name: self.manifest.name.clone(),
            path: self.dir.to_string_lossy().into_owned(),
            description,
            created_at: self.manifest.created_at.clone(),
        })
    }

    pub fn set_description(&mut self, description: &str) -> Result<()> {
        if description.len() > 10_000 {
            return Err(AppError::new(
                ErrorCode::InvalidInput,
                "The description is too long.",
            ));
        }
        self.db
            .execute(
                "INSERT INTO setting (key, value) VALUES ('description', ?1)
                 ON CONFLICT (key) DO UPDATE SET value = excluded.value",
                [description],
            )
            .map_err(database_error)?;
        Ok(())
    }

    /// Changes are already durable; this folds the write-ahead log into the
    /// database file so the folder is tidy to copy or back up.
    pub fn checkpoint(&self) -> Result<()> {
        self.db
            .query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()))
            .map_err(database_error)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrations_are_valid() {
        assert!(Migrations::from_slice(MIGRATIONS).validate().is_ok());
    }
}
