//! Deterministic procedural synthesis. Pure computation: no I/O, no Tauri.
//!
//! The same recipe and [`ENGINE_VERSION`] give identical samples. All
//! transcendental maths goes through `libm` and all randomness through ChaCha8.

pub mod dsp;
mod preset;
mod recipe;
mod render;
mod voice;

pub use preset::{Category, MAX_LAYERS, Macros, Preset, PresetError, presets};
pub use recipe::{Drive, DriveKind, Filter, FilterKind, Layer, Lfo, Master, Recipe, Source};
pub use render::{Rendered, render};
pub use voice::{DrumVoice, SynthPatch, SynthPreset, render_drum, render_note, synth_presets};

/// Increase whenever a change alters rendered output.
pub const ENGINE_VERSION: u32 = 1;
pub const SAMPLE_RATE: u32 = 48_000;
pub const MIN_DURATION_SECS: f64 = 0.05;
pub const MAX_DURATION_SECS: f64 = 30.0;
