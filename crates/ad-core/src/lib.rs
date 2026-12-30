//! Types shared by the Rust modules and the UI. No I/O and no Tauri.
//!
//! `cargo test` writes TypeScript copies of these into `src/generated/`.

mod error;

pub use error::{AppError, ErrorCode, Result};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

pub const APP_NAME: &str = "AudioDerg";
pub const PROJECT_EXTENSION: &str = "adproj";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ProjectInfo {
    pub id: String,
    pub name: String,
    pub path: String,
    pub description: String,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RecentProject {
    pub name: String,
    pub path: String,
    /// The project could not be found where it was last seen.
    pub missing: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct AppSettings {
    /// Interface zoom, 0.8 to 1.5.
    pub ui_scale: f32,
    pub sidebar_collapsed: bool,
    pub inspector_collapsed: bool,
    pub reopen_last_project: bool,
    /// Where "New project" starts. Empty means the platform default.
    pub project_folder: String,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            ui_scale: 1.0,
            sidebar_collapsed: false,
            inspector_collapsed: false,
            reopen_last_project: true,
            project_folder: String::new(),
        }
    }
}

impl AppSettings {
    /// Bring values from disk or the UI into their supported ranges.
    pub fn clamped(mut self) -> Self {
        self.ui_scale = if self.ui_scale.is_finite() {
            self.ui_scale.clamp(0.8, 1.5)
        } else {
            1.0
        };
        self
    }
}

/// Everything the UI needs to draw itself.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AppState {
    pub version: String,
    pub project: Option<ProjectInfo>,
    pub recents: Vec<RecentProject>,
    pub settings: AppSettings,
}
