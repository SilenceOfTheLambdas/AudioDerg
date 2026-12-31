//! Assets, non-destructive edits and export settings. Frames are at 48 kHz.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum FadeCurve {
    Linear,
    EqualPower,
}

/// Applied in list order; positions refer to the signal as it stands at that step.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "op", rename_all = "camelCase")]
#[ts(export)]
pub enum EditOp {
    Trim {
        start: u32,
        end: u32,
    },
    Gain {
        db: f32,
    },
    FadeIn {
        frames: u32,
        curve: FadeCurve,
    },
    FadeOut {
        frames: u32,
        curve: FadeCurve,
    },
    Reverse,
    #[serde(rename_all = "camelCase")]
    Normalize {
        peak_db: f32,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum AssetKind {
    Sfx,
    Music,
    Other,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum Origin {
    Import,
    Procedural,
}

/// The parts of an asset the user may change directly.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AssetDetails {
    pub name: String,
    pub kind: AssetKind,
    pub category: String,
    pub favourite: bool,
    pub tags: Vec<String>,
    /// Ids of the collections holding this asset.
    pub collections: Vec<String>,
    pub licence: String,
    pub attribution: String,
    pub licence_url: String,
    pub terms_note: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Asset {
    pub id: String,
    #[serde(flatten)]
    pub details: AssetDetails,
    pub origin: Origin,
    pub format: String,
    pub sample_rate: u32,
    pub channels: u16,
    /// Length after edits.
    pub frames: u32,
    pub edits: Vec<EditOp>,
    pub loop_start: Option<u32>,
    pub loop_end: Option<u32>,
    pub original_filename: Option<String>,
    /// The settings it was generated with, for "Vary again".
    pub request: Option<crate::GenerateRequest>,
    pub variation: Option<u32>,
    pub created_at: String,
    /// Goes up each time the sound is saved over, so that nothing made from
    /// the old audio is reused.
    pub revision: u32,
    /// The audio file is not where the project expects it.
    pub missing: bool,
}

/// An earlier state of a sound that was saved over.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AssetVersion {
    pub revision: u32,
    pub replaced_at: String,
}

/// What saving over a sound did.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SoundUpdate {
    pub asset: Asset,
    /// Clips that could not grow to the new length without covering the next.
    pub cut: u32,
    /// A trim made in the Audio view no longer applies and was dropped.
    pub trim_cleared: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
pub struct Collection {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct Library {
    pub assets: Vec<Asset>,
    pub collections: Vec<Collection>,
    /// Audio files in the project that no asset refers to.
    pub orphans: u32,
    /// Deleted sounds that can be restored, the latest first.
    pub trash: Vec<TrashedSound>,
}

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct TrashedSound {
    pub id: String,
    pub name: String,
}

/// Where a sound is used in the arrangement.
#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct AssetUsage {
    pub clips: u32,
    /// Names of the tracks holding those clips.
    pub tracks: Vec<String>,
    /// Names of the patterns with a pad that plays it.
    pub patterns: Vec<String>,
}

/// What restoring a sound could put back into the arrangement.
#[derive(Debug, Clone, Default, Serialize, TS)]
#[ts(export)]
pub struct Restored {
    pub restored: u32,
    /// Uses whose place has since been taken or removed.
    pub skipped: u32,
}

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct Rejected {
    pub file: String,
    pub reason: String,
}

#[derive(Debug, Clone, Default, Serialize, TS)]
#[ts(export)]
pub struct ImportReport {
    pub imported: Vec<String>,
    pub rejected: Vec<Rejected>,
}

/// Min/max pairs per bucket, one list per channel.
#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct Peaks {
    pub frames: u32,
    pub channels: Vec<Vec<f32>>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum ExportFormat {
    Wav,
    Flac,
    Ogg,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum SampleDepth {
    Pcm16,
    Pcm24,
    Float32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ExportSettings {
    pub format: ExportFormat,
    pub sample_rate: u32,
    /// Ignored for OGG.
    pub depth: SampleDepth,
    /// OGG only, 0 to 10.
    pub quality: f32,
    pub channels: u16,
    /// Scale so the peak lands here, in dBFS.
    pub normalize_db: Option<f32>,
    /// Empty means the project's `exports` folder.
    pub folder: String,
    pub name_template: String,
    /// Overwrite files of the same name instead of numbering the new one.
    pub replace: bool,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ExportRecord {
    pub id: String,
    pub asset_id: String,
    pub asset_name: String,
    pub settings: ExportSettings,
    pub path: String,
    /// `None` if it worked.
    pub error: Option<String>,
    pub created_at: String,
}
