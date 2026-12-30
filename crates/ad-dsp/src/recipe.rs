//! A recipe fully describes a sound, with every value resolved.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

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

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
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
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, TS)]
#[serde(deny_unknown_fields)]
#[ts(export)]
pub struct Layer {
    pub source: Source,
    pub gain: f64,
    /// -1 is left, 1 is right. Any panned layer makes the sound stereo.
    #[serde(default)]
    pub pan: f64,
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

impl Layer {
    /// Every number forced into a range the renderer handles well.
    pub fn clamped(mut self) -> Self {
        fn fix(value: &mut f64, min: f64, max: f64) {
            *value = if value.is_finite() {
                value.clamp(min, max)
            } else {
                min.max(0.0)
            };
        }
        fn points(list: &mut Vec<[f64; 2]>, range: f64) {
            list.truncate(16);
            for [time, value] in list {
                fix(time, 0.0, 1.0);
                fix(value, -range, range);
            }
        }
        fix(&mut self.gain, 0.0, 4.0);
        fix(&mut self.pan, -1.0, 1.0);
        fix(&mut self.freq, 1.0, 20_000.0);
        fix(&mut self.delay, 0.0, 1.0);
        fix(&mut self.length, 0.0, 1.0);
        for value in &mut self.env {
            fix(value, 0.0, 1.0);
        }
        points(&mut self.pitch, 96.0);
        fix(&mut self.repeat, 0.0, 200.0);
        if let Some(lfo) = &mut self.lfo {
            fix(&mut lfo.rate, 0.0, 200.0);
            fix(&mut lfo.pitch, -48.0, 48.0);
            fix(&mut lfo.amp, 0.0, 1.0);
        }
        if let Some(filter) = &mut self.filter {
            fix(&mut filter.cutoff, 10.0, 20_000.0);
            fix(&mut filter.q, 0.1, 30.0);
            points(&mut filter.sweep, 12.0);
        }
        if let Some(drive) = &mut self.drive {
            fix(&mut drive.amount, 0.0, 20.0);
        }
        self
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, TS)]
#[serde(deny_unknown_fields)]
#[ts(export)]
pub struct Lfo {
    pub rate: f64,
    /// Depth in semitones.
    #[serde(default)]
    pub pitch: f64,
    /// Depth of tremolo, 0 to 1.
    #[serde(default)]
    pub amp: f64,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum FilterKind {
    Low,
    High,
    Band,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, TS)]
#[serde(deny_unknown_fields)]
#[ts(export)]
pub struct Filter {
    pub kind: FilterKind,
    pub cutoff: f64,
    #[serde(default = "default_q")]
    pub q: f64,
    /// `[time, octaves]` points applied to the cutoff.
    #[serde(default)]
    pub sweep: Vec<[f64; 2]>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum DriveKind {
    Soft,
    Hard,
    Crush,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, TS)]
#[serde(deny_unknown_fields)]
#[ts(export)]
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
