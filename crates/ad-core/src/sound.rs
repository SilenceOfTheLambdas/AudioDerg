//! Generation and transport types.

use crate::{Pattern, Scene, Song};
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

#[derive(Debug, Clone, Deserialize, Serialize, TS, PartialEq)]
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
    /// Hand-edited layers. They replace the preset's, and intensity and
    /// texture then have no effect.
    #[serde(default)]
    pub layers: Option<Vec<ad_dsp::Layer>>,
    /// A sound built in the graph editor. It replaces the preset, whose id may
    /// then be empty.
    #[serde(default)]
    pub graph: Option<ad_dsp::Graph>,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct VariationInfo {
    pub duration_secs: f64,
    pub peak_db: f64,
    /// Decibels the peak guard removed; 0 if it did nothing.
    pub limited_db: f64,
    /// The seed that gives this variation as variation 0 of `graph`.
    pub seed: u32,
    /// Its own graph, if it was made from one.
    pub graph: Option<ad_dsp::Graph>,
    pub scopes: Vec<ad_dsp::Scope>,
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

/// Something that can be played or drawn.
#[derive(Debug, Clone, PartialEq, Deserialize, Serialize, TS)]
#[serde(tag = "kind", rename_all = "lowercase")]
#[ts(export)]
pub enum PlayTarget {
    Variation {
        generation: u32,
        index: u32,
    },
    /// A graph's variation before it is trimmed, faded, looped or reversed.
    Draft {
        generation: u32,
        index: u32,
    },
    Asset {
        id: String,
    },
    /// A built-in sound, as the factory preset has it.
    Preset {
        id: String,
    },
    /// The arrangement, as sent.
    Song {
        song: Box<Song>,
    },
    /// A soundscape, as sent.
    Scene {
        scene: Box<Scene>,
    },
    /// One pass of a pattern at a tempo.
    Pattern {
        pattern: Box<Pattern>,
        tempo: f64,
        beats: u8,
    },
}
