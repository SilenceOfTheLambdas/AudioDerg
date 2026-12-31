//! Settings and the recent-project list, kept in the app's config directory.

use std::fs;
use std::path::{Path, PathBuf};

use ad_core::{AppSettings, RecentProject, Result};
use serde::{Deserialize, Serialize, de::DeserializeOwned};

use crate::fsutil::{io_error, write_json};

const MAX_RECENTS: usize = 10;

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Entry {
    name: String,
    path: String,
}

#[derive(Debug, Clone)]
pub struct AppStore {
    dir: PathBuf,
}

impl AppStore {
    pub fn new(dir: PathBuf) -> Result<Self> {
        fs::create_dir_all(&dir).map_err(|e| io_error("create", &dir, e))?;
        Ok(Self { dir })
    }

    pub fn log_path(&self) -> PathBuf {
        self.dir.join("errors.log")
    }

    /// A missing file gives the default. An unreadable one is set aside, not
    /// overwritten, and also gives the default.
    fn read<T: DeserializeOwned + Default>(&self, file: &str) -> T {
        let path = self.dir.join(file);
        let Ok(text) = fs::read_to_string(&path) else {
            return T::default();
        };
        serde_json::from_str(&text).unwrap_or_else(|_| {
            let _ = fs::rename(&path, path.with_extension("json.bad"));
            T::default()
        })
    }

    pub fn settings(&self) -> AppSettings {
        self.read::<AppSettings>("settings.json").clamped()
    }

    pub fn save_settings(&self, settings: AppSettings) -> Result<()> {
        write_json(&self.dir.join("settings.json"), &settings.clamped())
    }

    pub fn recents(&self) -> Vec<RecentProject> {
        self.read::<Vec<Entry>>("recent.json")
            .into_iter()
            .map(|e| RecentProject {
                missing: !Path::new(&e.path).join("project.json").is_file(),
                name: e.name,
                path: e.path,
            })
            .collect()
    }

    /// Put a project at the top of the list.
    pub fn remember(&self, name: &str, path: &str) -> Result<()> {
        let mut entries: Vec<Entry> = self.read("recent.json");
        entries.retain(|e| e.path != path);
        entries.insert(
            0,
            Entry {
                name: name.into(),
                path: path.into(),
            },
        );
        entries.truncate(MAX_RECENTS);
        write_json(&self.dir.join("recent.json"), &entries)
    }

    pub fn forget(&self, path: &str) -> Result<()> {
        let mut entries: Vec<Entry> = self.read("recent.json");
        entries.retain(|e| e.path != path);
        write_json(&self.dir.join("recent.json"), &entries)
    }
}
