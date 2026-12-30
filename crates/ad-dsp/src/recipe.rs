//! A recipe fully describes a sound, with every value resolved.

use serde::{Deserialize, Serialize};

use crate::preset::Macros;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Recipe {
    pub engine_version: u32,
    pub preset_id: String,
    pub preset_version: u32,
    pub seed: u64,
    pub variation: u32,
    pub frames: u32,
    pub sample_rate: u32,
    pub macros: Macros,
    pub layers: Vec<Layer>,
    pub master: Master,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Source {
    Sine,
    Triangle,
    Square,
    Saw,
    White,
    Pink,
    Brown,
}

/// Times are fractions, so changing the duration stretches the whole sound.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Layer {
    pub source: Source,
    pub gain: f64,
    /// Hz. Ignored by noise.
    #[serde(default = "default_freq")]
    pub freq: f64,
    /// Start, as a fraction of the sound.
    #[serde(default)]
    pub delay: f64,
    /// Length, as a fraction of the sound.
    #[serde(default = "one")]
    pub length: f64,
    /// Attack, decay, sustain level, release; times as fractions of the layer.
    #[serde(default = "default_env")]
    pub env: [f64; 4],
    /// `[time, semitones]` points.
    #[serde(default)]
    pub pitch: Vec<[f64; 2]>,
    #[serde(default)]
    pub lfo: Option<Lfo>,
    #[serde(default)]
    pub filter: Option<Filter>,
    #[serde(default)]
    pub drive: Option<Drive>,
    /// Retrigger rate in Hz; each pulse decays by the next one. 0 is off.
    #[serde(default)]
    pub repeat: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Lfo {
    pub rate: f64,
    /// Depth in semitones.
    #[serde(default)]
    pub pitch: f64,
    /// Depth of tremolo, 0 to 1.
    #[serde(default)]
    pub amp: f64,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum FilterKind {
    Low,
    High,
    Band,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Filter {
    pub kind: FilterKind,
    pub cutoff: f64,
    #[serde(default = "default_q")]
    pub q: f64,
    /// `[time, octaves]` points applied to the cutoff.
    #[serde(default)]
    pub sweep: Vec<[f64; 2]>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum DriveKind {
    Soft,
    Hard,
    Crush,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Drive {
    pub kind: DriveKind,
    /// 0 is clean.
    pub amount: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields, default)]
pub struct Master {
    pub gain: f64,
    pub drive: f64,
}

impl Default for Master {
    fn default() -> Self {
        Self {
            gain: 1.0,
            drive: 0.0,
        }
    }
}

fn one() -> f64 {
    1.0
}
fn default_freq() -> f64 {
    440.0
}
fn default_q() -> f64 {
    0.707
}
fn default_env() -> [f64; 4] {
    [0.01, 0.2, 0.7, 0.2]
}
