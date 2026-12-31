//! Audio files: decoding, non-destructive edits, waveform peaks and export.

mod analysis;
mod compose;
mod decode;
mod edit;
mod encode;
mod peaks;
mod resample;
mod scene;
mod song;

pub use analysis::{describe, note_overload};
pub use compose::{Line, add_loop, compose};
pub use decode::{MAX_BYTES, MAX_SECONDS, decode};
pub use edit::apply;
pub use encode::{export, export_path, write_wav};
pub use peaks::Pyramid;
pub use resample::{convert_channels, resample};
pub use scene::{
    Event, NoteCache, add_scene, blend, events, new_chords, presence, render_scene, voicings,
    write_scene,
};
pub use song::{
    PartCache, Sounds, levels, mix, mix_region, mix_with, pattern_frames, render_pattern,
    render_pattern_with,
};

/// The rate audio is edited and played at.
pub const RATE: u32 = 48_000;

#[derive(Debug, Clone, PartialEq)]
pub struct Audio {
    /// 1 or 2.
    pub channels: u16,
    pub rate: u32,
    /// Interleaved.
    pub samples: Vec<f32>,
}

impl Audio {
    pub fn frames(&self) -> usize {
        self.samples.len() / usize::from(self.channels.max(1))
    }
}

#[derive(Debug, thiserror::Error)]
pub enum MediaError {
    /// Plain-language reason a file or setting cannot be used.
    #[error("{0}")]
    Unsupported(String),
    #[error("{0}")]
    Io(#[from] std::io::Error),
    #[error("the encoded file failed its check: {0}")]
    Verify(String),
}

pub type Result<T> = std::result::Result<T, MediaError>;

fn unsupported(reason: impl Into<String>) -> MediaError {
    MediaError::Unsupported(reason.into())
}
