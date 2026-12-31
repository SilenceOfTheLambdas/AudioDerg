//! Types shared by the Rust modules and the UI. No I/O and no Tauri.
//!
//! `cargo test` writes TypeScript copies of these into `src/generated/`.

mod error;
mod library;
mod scene;
mod song;
mod sound;

pub use ad_dsp::{DrumVoice, Layer, SynthPatch};
pub use library::{
    Asset, AssetDetails, AssetKind, AssetUsage, AssetVersion, Collection, EditOp, ExportFormat,
    ExportRecord, ExportSettings, FadeCurve, ImportReport, Library, Origin, Peaks, Rejected,
    Restored, SampleDepth, SoundUpdate, TrashedSound,
};
pub use scene::{Chord, ChordKind, MAX_SCENE_FRAMES, Role, Scene, SceneLayer, SceneRequest};
pub use song::{
    ClipSource, ComposeRequest, Instrument, MAX_SONG_FRAMES, Mood, Note, Part, Pattern,
    STEPS_PER_BEAT, Scale, Song, SongClip, SongInfo, Track,
};
pub use sound::{
    AudioDevice, GenerateRequest, Generation, PlayTarget, PresetInfo, TransportState,
    TransportStatus, VariationInfo,
};

pub use error::{AppError, ErrorCode, Result};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

pub const APP_NAME: &str = "AudioDerg";
pub const PROJECT_EXTENSION: &str = "adproj";
pub const BUFFER_SIZES: [u32; 4] = [256, 512, 1024, 2048];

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
    pub inspector_collapsed: bool,
    pub library_collapsed: bool,
    pub reopen_last_project: bool,
    /// Where "New project" starts. Empty means the platform default.
    pub project_folder: String,
    /// Output device id. Empty follows the system default.
    pub audio_device: String,
    /// Frames per audio buffer.
    pub buffer_size: u32,
    /// Output volume, 0 to 1.
    pub volume: f32,
    /// Whether opening a project lets MCP clients in without being asked.
    pub mcp_on_open: McpOnOpen,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum McpOnOpen {
    #[default]
    Off,
    /// Clients may look but not change anything.
    Inspect,
    Edit,
}

/// How an MCP client's settings stand with respect to this app.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum McpClientState {
    /// The client's program was not found.
    Missing,
    Absent,
    Added,
    /// An entry of our name that starts something else.
    Different,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct McpClient {
    pub id: String,
    pub name: String,
    pub state: McpClientState,
}

/// What a client needs to start the MCP helper.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct McpSetup {
    pub command: String,
    pub args: Vec<String>,
    pub clients: Vec<McpClient>,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            ui_scale: 1.0,
            inspector_collapsed: false,
            library_collapsed: false,
            reopen_last_project: true,
            project_folder: String::new(),
            audio_device: String::new(),
            buffer_size: 512,
            volume: 0.8,
            mcp_on_open: McpOnOpen::Off,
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
        self.volume = if self.volume.is_finite() {
            self.volume.clamp(0.0, 1.0)
        } else {
            0.8
        };
        if !BUFFER_SIZES.contains(&self.buffer_size) {
            self.buffer_size = 512;
        }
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
    // Changes on every open, even when reopening the same project.
    pub project_session: Option<String>,
    pub recents: Vec<RecentProject>,
    pub settings: AppSettings,
    /// Where what went wrong is written down.
    pub error_log: String,
}
