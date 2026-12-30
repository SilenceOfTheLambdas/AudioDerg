//! Audio files: decoding, non-destructive edits, waveform peaks and export.

mod decode;
mod edit;
mod encode;
mod peaks;
mod resample;

pub use decode::{MAX_BYTES, MAX_SECONDS, decode};
pub use edit::apply;
pub use encode::{export, write_wav};
pub use peaks::Pyramid;
pub use resample::{convert_channels, resample};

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
