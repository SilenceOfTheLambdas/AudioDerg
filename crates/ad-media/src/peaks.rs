//! Min/max summaries for drawing waveforms.

use ad_core::Peaks;

use crate::Audio;

const BLOCK: usize = 256;

/// One summary level over the audio, so wide views do not rescan every sample.
pub struct Pyramid {
    /// Per channel, one (min, max) per block.
    blocks: Vec<Vec<(f32, f32)>>,
}

fn extent(samples: impl Iterator<Item = (f32, f32)>) -> (f32, f32) {
    let (min, max) = samples.fold((f32::MAX, f32::MIN), |(lo, hi), (a, b)| {
        (lo.min(a), hi.max(b))
    });
    if min > max { (0.0, 0.0) } else { (min, max) }
}

impl Pyramid {
    pub fn new(audio: &Audio) -> Self {
        let channels = usize::from(audio.channels);
        let blocks = (0..channels)
            .map(|c| {
                audio
                    .samples
                    .chunks(BLOCK * channels)
                    .map(|block| extent(block.iter().skip(c).step_by(channels).map(|&s| (s, s))))
                    .collect()
            })
            .collect();
        Self { blocks }
    }

    /// `buckets` pairs covering frames `start..end`. `samples` must be the
    /// audio this was built from.
    pub fn query(&self, samples: &[f32], start: usize, end: usize, buckets: usize) -> Peaks {
        let channels = self.blocks.len().max(1);
        let frames = samples.len() / channels;
        let end = end.min(frames);
        let start = start.min(end);
        let span = end - start;
        let buckets = buckets.clamp(1, 8192).min(span.max(1));
        let out = (0..channels)
            .map(|c| {
                (0..buckets)
                    .flat_map(|i| {
                        let from = start + i * span / buckets;
                        let to = (start + (i + 1) * span / buckets).max(from + 1).min(end);
                        let (min, max) = if span / buckets >= BLOCK * 2 {
                            // Whole blocks: exact enough at this zoom.
                            let level = &self.blocks[c];
                            let last = to.div_ceil(BLOCK).min(level.len());
                            extent(level[(from / BLOCK).min(last)..last].iter().copied())
                        } else {
                            extent(
                                (from..to)
                                    .map(|f| samples[f * channels + c])
                                    .map(|s| (s, s)),
                            )
                        };
                        [min, max]
                    })
                    .collect()
            })
            .collect();
        Peaks {
            frames: frames as u32,
            channels: out,
        }
    }
}
