//! Generation and transport types.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PresetInfo {
    pub id: String,
    pub name: String,
    pub category: String,
    pub duration_secs: f64,
    pub intensity: f64,
    pub texture: f64,
    pub randomness: f64,
}

#[derive(Debug, Clone, Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct GenerateRequest {
    pub preset_id: String,
    pub duration_secs: f64,
    /// Semitones.
    pub pitch: f64,
    pub intensity: f64,
    pub texture: f64,
    pub randomness: f64,
    pub seed: u32,
    pub variations: u32,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct VariationInfo {
    pub duration_secs: f64,
    pub peak_db: f64,
    /// Decibels the peak guard removed; 0 if it did nothing.
    pub limited_db: f64,
}

/// One press of "Generate". The audio stays in memory until the next one.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Generation {
    pub id: u32,
    pub request: GenerateRequest,
    pub variations: Vec<VariationInfo>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum TransportStatus {
    #[default]
    Stopped,
    Playing,
    Paused,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TransportState {
    pub status: TransportStatus,
    pub position_secs: f64,
    pub duration_secs: f64,
    pub looping: bool,
    /// Why there is no sound, in plain language.
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct AudioDevice {
    pub id: String,
    pub name: String,
}
