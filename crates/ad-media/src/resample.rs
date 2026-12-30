use rubato::audioadapter_buffers::direct::InterleavedSlice;
use rubato::{Fft, FixedSync, Resampler};

use crate::{Audio, Result, unsupported};

pub fn convert_channels(audio: &Audio, channels: u16) -> Audio {
    let samples = match (audio.channels, channels) {
        (1, 2) => audio.samples.iter().flat_map(|&s| [s, s]).collect(),
        (2, 1) => audio
            .samples
            .as_chunks::<2>()
            .0
            .iter()
            .map(|f| (f[0] + f[1]) * 0.5)
            .collect(),
        _ => audio.samples.clone(),
    };
    Audio {
        channels,
        rate: audio.rate,
        samples,
    }
}

/// Change the sample rate. The same input always gives the same output.
pub fn resample(audio: &Audio, rate: u32) -> Result<Audio> {
    if rate == audio.rate || audio.samples.is_empty() {
        return Ok(Audio {
            rate,
            ..audio.clone()
        });
    }
    let fail = |e: &dyn std::fmt::Display| unsupported(format!("Could not resample: {e}"));
    let channels = usize::from(audio.channels);
    let mut resampler = Fft::<f32>::new(
        audio.rate as usize,
        rate as usize,
        1024,
        channels,
        FixedSync::Both,
    )
    .map_err(|e| fail(&e))?;
    let input =
        InterleavedSlice::new(&audio.samples, channels, audio.frames()).map_err(|e| fail(&e))?;
    let output = resampler
        .process_all(&input, audio.frames(), None)
        .map_err(|e| fail(&e))?;
    let frames = (audio.frames() as u64 * u64::from(rate)).div_ceil(u64::from(audio.rate));
    let mut samples = output.take_data();
    samples.resize(frames as usize * channels, 0.0);
    Ok(Audio {
        channels: audio.channels,
        rate,
        samples,
    })
}
