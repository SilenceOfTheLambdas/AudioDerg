//! A soundscape: chords, up to five synth layers and one curve that shapes the
//! whole piece. `ad-media` turns it into audio or into tracks.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::{AppError, ErrorCode, Mood, Result, Scale};

/// Four minutes at 48 kHz.
pub const MAX_SCENE_FRAMES: u32 = 4 * 60 * 48_000;
/// Soundscapes are in 4/4.
pub const SCENE_BEATS: u32 = 4;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum ChordKind {
    Triad,
    Seventh,
    Ninth,
    Sus,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Chord {
    /// Step of the scale it is built on, 0 to 6.
    pub degree: u8,
    pub kind: ChordKind,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum Role {
    /// The key note, held low.
    Drone,
    Chords,
    /// The chord's root, repeated.
    Pulse,
    Arp,
    /// A few high notes.
    Sparkle,
}

impl Role {
    pub const ALL: [Self; 5] = [
        Self::Drone,
        Self::Chords,
        Self::Pulse,
        Self::Arp,
        Self::Sparkle,
    ];

    pub fn name(self) -> &'static str {
        match self {
            Self::Drone => "Drone",
            Self::Chords => "Chords",
            Self::Pulse => "Pulse",
            Self::Arp => "Arp",
            Self::Sparkle => "Sparkle",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct SceneLayer {
    pub role: Role,
    pub on: bool,
    /// 0 to 1.
    pub level: f64,
    /// The dot on the sound pad: dark to bright.
    pub x: f64,
    /// Still to moving.
    pub y: f64,
    /// Synth presets at the pad's corners: dark and still, bright and still,
    /// dark and moving, bright and moving.
    pub corners: [String; 4],
    /// How many notes, 0 to 1.
    pub density: f64,
    /// The height of the journey at which the layer comes in.
    pub joins: f64,
    pub seed: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Scene {
    /// What it was written from, for new chords in the same spirit.
    pub mood: Mood,
    pub tempo: f64,
    /// 0 is C.
    pub key: u8,
    pub scale: Scale,
    pub bars: u16,
    /// Bars each chord lasts.
    pub chord_bars: u8,
    /// Played round and round.
    pub chords: Vec<Chord>,
    pub layers: Vec<SceneLayer>,
    /// `[time, height]`, both 0 to 1. Height opens the filters, brings layers
    /// in and adds reverb.
    pub journey: Vec<[f64; 2]>,
    /// Reverb over everything, 0 to 1.
    pub space: f64,
    /// Ends where it starts, instead of ringing out.
    pub looped: bool,
}

/// What a new soundscape is made from.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct SceneRequest {
    pub mood: Mood,
    pub key: u8,
    /// About how long; it is rounded to whole rounds of the chords.
    pub secs: f64,
    pub looped: bool,
    pub seed: u32,
}

fn invalid(message: &str) -> AppError {
    AppError::new(ErrorCode::InvalidInput, message)
}

fn fix(value: &mut f64, lo: f64, hi: f64) {
    *value = if value.is_finite() {
        value.clamp(lo, hi)
    } else {
        lo
    };
}

impl Scene {
    pub fn frames_per_bar(&self) -> f64 {
        48_000.0 * 60.0 / self.tempo * f64::from(SCENE_BEATS)
    }

    /// Force numbers into range and refuse what cannot be played.
    pub fn validated(mut self) -> Result<Self> {
        fix(&mut self.tempo, 40.0, 180.0);
        self.key %= 12;
        if ![1, 2, 4].contains(&self.chord_bars) {
            self.chord_bars = 2;
        }
        if self.chords.is_empty() || self.chords.len() > 16 {
            return Err(invalid("Use 1 to 16 chords."));
        }
        for chord in &mut self.chords {
            chord.degree %= 7;
        }
        let longest = (f64::from(MAX_SCENE_FRAMES) / self.frames_per_bar()) as u16;
        self.bars = self.bars.clamp(1, longest.max(1));
        let mut roles = Vec::new();
        for layer in &mut self.layers {
            if roles.contains(&layer.role) {
                return Err(invalid("Each layer can be there only once."));
            }
            roles.push(layer.role);
            for value in [
                &mut layer.level,
                &mut layer.x,
                &mut layer.y,
                &mut layer.density,
                &mut layer.joins,
            ] {
                fix(value, 0.0, 1.0);
            }
        }
        self.journey.truncate(32);
        for [t, v] in &mut self.journey {
            fix(t, 0.0, 1.0);
            fix(v, 0.0, 1.0);
        }
        self.journey.sort_by(|a, b| a[0].total_cmp(&b[0]));
        fix(&mut self.space, 0.0, 1.0);
        Ok(self)
    }
}
