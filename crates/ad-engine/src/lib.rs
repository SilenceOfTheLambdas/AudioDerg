//! Plays prepared buffers. The audio callback never allocates, locks or blocks.

mod engine;
mod mixer;

pub use engine::{Engine, Listener};
pub use mixer::{Command, Mixer, Status};

pub const SAMPLE_RATE: u32 = 48_000;
