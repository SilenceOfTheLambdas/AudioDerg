//! The arrangement and its patterns. Clip positions are frames at 48 kHz;
//! patterns are in steps, four to a beat, and follow the tempo.

use ad_dsp::{DrumVoice, SynthPatch};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::{AppError, ErrorCode, Result};

pub const STEPS_PER_BEAT: u32 = 4;
pub const MAX_TRACKS: usize = 16;
pub const MAX_PATTERNS: usize = 64;
/// Most hits one note can be split into.
pub const MAX_ROLL: u8 = 4;
pub const MAX_BARS: u8 = 8;

/// Ten minutes at 48 kHz.
pub const MAX_SONG_FRAMES: u32 = 10 * 60 * 48_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum Scale {
    Major,
    Minor,
    Dorian,
    Mixolydian,
    MajorPentatonic,
    MinorPentatonic,
}

impl Scale {
    /// Semitones above the root.
    pub fn steps(self) -> &'static [u8] {
        match self {
            Self::Major => &[0, 2, 4, 5, 7, 9, 11],
            Self::Minor => &[0, 2, 3, 5, 7, 8, 10],
            Self::Dorian => &[0, 2, 3, 5, 7, 9, 10],
            Self::Mixolydian => &[0, 2, 4, 5, 7, 9, 10],
            Self::MajorPentatonic => &[0, 2, 4, 7, 9],
            Self::MinorPentatonic => &[0, 3, 5, 7, 10],
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "camelCase")]
#[ts(export)]
pub enum Instrument {
    Synth {
        patch: SynthPatch,
    },
    Drum {
        voice: DrumVoice,
    },
    /// A library sound on a pad.
    #[serde(rename_all = "camelCase")]
    Sample {
        asset_id: String,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Note {
    pub step: u16,
    /// Steps held. Drums and pads ignore it.
    pub length: u16,
    /// MIDI note number. Drums and pads ignore it.
    pub pitch: u8,
    pub velocity: f32,
    /// How likely it is to sound, from 0 to 1; always when absent. Decided by
    /// the pattern's seed, so every pass and every export agree.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub chance: Option<f32>,
    /// Hits spread evenly over the step (the whole note for a synth); one when
    /// absent.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub roll: Option<u8>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Part {
    pub name: String,
    pub instrument: Instrument,
    pub notes: Vec<Note>,
    /// Set once a row is edited by hand, so that the beat map leaves it alone.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    #[ts(optional, as = "Option<bool>")]
    pub locked: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Pattern {
    pub id: String,
    pub name: String,
    pub bars: u8,
    /// 0 to 1: how late the off-beat steps fall.
    pub swing: f32,
    /// Chooses which of the notes with a chance sound.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub seed: Option<u32>,
    pub parts: Vec<Part>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "lowercase")]
#[ts(export)]
pub enum ClipSource {
    Asset { id: String },
    Pattern { id: String },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SongClip {
    pub id: String,
    pub source: ClipSource,
    pub start: u32,
    /// Offset into the source. A pattern repeats as often as the clip needs.
    pub source_in: u32,
    pub length: u32,
    pub gain_db: f32,
    pub fade_in: u32,
    pub fade_out: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Track {
    pub id: String,
    pub name: String,
    pub color: String,
    pub gain_db: f32,
    pub pan: f32,
    pub mute: bool,
    pub solo: bool,
    pub clips: Vec<SongClip>,
}

/// A project's one arrangement.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct Song {
    pub tempo: f64,
    pub beats_per_bar: u8,
    /// 0 is C.
    pub key: u8,
    pub scale: Scale,
    pub master_db: f32,
    pub loop_region: Option<(u32, u32)>,
    pub tracks: Vec<Track>,
    pub patterns: Vec<Pattern>,
}

impl Default for Song {
    fn default() -> Self {
        Self {
            tempo: 120.0,
            beats_per_bar: 4,
            key: 0,
            scale: Scale::Minor,
            master_db: 0.0,
            loop_region: None,
            tracks: Vec::new(),
            patterns: Vec::new(),
        }
    }
}

fn invalid(message: &str) -> AppError {
    AppError::new(ErrorCode::InvalidInput, message)
}

fn clamp(value: &mut f32, lo: f32, hi: f32) {
    *value = if value.is_finite() {
        value.clamp(lo, hi)
    } else {
        0.0_f32.clamp(lo, hi)
    };
}

impl Pattern {
    pub fn steps(&self, beats_per_bar: u8) -> u32 {
        u32::from(self.bars) * u32::from(beats_per_bar) * STEPS_PER_BEAT
    }
}

impl Song {
    /// Force numbers into range and refuse structures that cannot be played.
    pub fn validated(mut self) -> Result<Self> {
        if !self.tempo.is_finite() {
            self.tempo = 120.0;
        }
        self.tempo = self.tempo.clamp(40.0, 240.0);
        if self.beats_per_bar != 3 {
            self.beats_per_bar = 4;
        }
        self.key %= 12;
        clamp(&mut self.master_db, -60.0, 6.0);
        self.loop_region = self
            .loop_region
            .filter(|(a, b)| a < b && *b <= MAX_SONG_FRAMES);
        if self.tracks.len() > MAX_TRACKS {
            return Err(invalid("A song holds at most 16 tracks."));
        }
        if self.patterns.len() > MAX_PATTERNS {
            return Err(invalid("A song holds at most 64 patterns."));
        }
        for pattern in &mut self.patterns {
            pattern.bars = pattern.bars.clamp(1, MAX_BARS);
            clamp(&mut pattern.swing, 0.0, 1.0);
            if pattern.parts.len() > 16 || pattern.parts.iter().any(|p| p.notes.len() > 1024) {
                return Err(invalid("That pattern has too many parts or notes."));
            }
            for part in &mut pattern.parts {
                if let Instrument::Synth { patch } = &mut part.instrument {
                    *patch = patch.clone().clamped();
                }
                for note in &mut part.notes {
                    note.length = note.length.clamp(1, 128);
                    note.pitch = note.pitch.min(127);
                    clamp(&mut note.velocity, 0.0, 1.0);
                    if let Some(chance) = &mut note.chance {
                        clamp(chance, 0.0, 1.0);
                    }
                    note.chance = note.chance.filter(|c| *c < 1.0);
                    note.roll = note.roll.map(|r| r.min(MAX_ROLL)).filter(|r| *r > 1);
                }
            }
        }
        for track in &mut self.tracks {
            clamp(&mut track.gain_db, -60.0, 6.0);
            clamp(&mut track.pan, -1.0, 1.0);
            if track.clips.len() > 500 {
                return Err(invalid("That track has too many clips."));
            }
            track.clips.sort_by_key(|c| c.start);
            let mut end = 0;
            for clip in &mut track.clips {
                clamp(&mut clip.gain_db, -60.0, 24.0);
                if clip.length == 0 || clip.start < end {
                    return Err(invalid("Clips on one track may not overlap."));
                }
                end = clip
                    .start
                    .checked_add(clip.length)
                    .filter(|e| *e <= MAX_SONG_FRAMES)
                    .ok_or_else(|| invalid("A song can be at most 10 minutes long."))?;
                clip.fade_in = clip.fade_in.min(clip.length);
                clip.fade_out = clip.fade_out.min(clip.length - clip.fade_in);
            }
        }
        Ok(self)
    }

    /// Where the last clip ends.
    pub fn frames(&self) -> u32 {
        self.tracks
            .iter()
            .flat_map(|t| &t.clips)
            .map(|c| c.start.saturating_add(c.length))
            .max()
            .unwrap_or(0)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum Mood {
    Calm,
    Tense,
    Heroic,
    Mysterious,
    Upbeat,
    Melancholy,
}

/// Settings for the loop generator. Tempo, key and scale come from the song.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ComposeRequest {
    pub mood: Mood,
    pub bars: u8,
    pub seed: u32,
}

/// What a mixdown of the arrangement measures.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SongInfo {
    pub frames: u32,
    /// Highest sample, in dBFS. Above 0 will clip.
    pub peak_db: f64,
    /// Peak of every 50 ms, 1 is full scale.
    pub levels: Vec<f32>,
}
