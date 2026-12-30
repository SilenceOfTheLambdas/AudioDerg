//! Deterministic procedural synthesis. Pure computation: no I/O, no Tauri.
//!
//! The same recipe and [`ENGINE_VERSION`] give identical samples. All
//! transcendental maths goes through `libm` and all randomness through ChaCha8.

pub mod dsp;
mod fx;
mod graph;
mod graph_render;
mod preset;
mod recipe;
mod render;
mod tone;
mod voice;

pub use fx::Room;
pub use graph::{
    Graph, GraphError, LfoShape, MAX_NODES, Module, Node, NoiseKind, Port, Shaper, Wave, Wire,
    oscillator, output,
};
pub use graph_render::{
    GRAPH_ENGINE_VERSION, GraphRecipe, GraphRender, Sampled, Scope, render_graph,
};
pub use preset::{Category, MAX_LAYERS, Macros, Preset, PresetError, presets};
pub use recipe::{Drive, DriveKind, Filter, FilterKind, Layer, Lfo, Master, Recipe, Source};
pub use render::{Rendered, render};
pub use voice::{
    DrumVoice, SynthPatch, SynthPreset, Voiced, loop_effects, part_effects, play_note, render_drum,
    render_note, synth_presets,
};

/// The layer engine. The graph engine has its own version.
/// Increase whenever a change alters rendered output.
pub const ENGINE_VERSION: u32 = 1;
pub const SAMPLE_RATE: u32 = 48_000;
pub const MIN_DURATION_SECS: f64 = 0.05;
pub const MAX_DURATION_SECS: f64 = 30.0;
