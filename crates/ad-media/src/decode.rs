use std::fs::File;
use std::path::Path;

use symphonia::core::codecs::audio::AudioDecoderOptions;
use symphonia::core::errors::Error;
use symphonia::core::formats::{FormatOptions, TrackType, probe::Hint};
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;

use crate::{Audio, Result, unsupported};

pub const MAX_BYTES: u64 = 500 * 1024 * 1024;
pub const MAX_SECONDS: u64 = 30 * 60;

fn unreadable(error: Error) -> crate::MediaError {
    unsupported(format!(
        "Not a readable WAV, FLAC, OGG Vorbis or MP3 file ({error})."
    ))
}

/// Read a whole file into memory, refusing anything over the limits.
pub fn decode(path: &Path) -> Result<Audio> {
    let file = File::open(path)?;
    let meta = file.metadata()?;
    if !meta.is_file() {
        return Err(unsupported("Not a file."));
    }
    if meta.len() > MAX_BYTES {
        return Err(unsupported("Larger than the 500 MB limit."));
    }
    let mut hint = Hint::new();
    if let Some(extension) = path.extension().and_then(|e| e.to_str()) {
        hint.with_extension(extension);
    }
    let stream = MediaSourceStream::new(Box::new(file), Default::default());
    let mut format = symphonia::default::get_probe()
        .probe(
            &hint,
            stream,
            FormatOptions::default(),
            MetadataOptions::default(),
        )
        .map_err(unreadable)?;
    let track = format
        .default_track(TrackType::Audio)
        .ok_or_else(|| unsupported("The file holds no audio."))?;
    let id = track.id;
    let params = track
        .codec_params
        .as_ref()
        .and_then(|p| p.audio())
        .ok_or_else(|| unsupported("The audio format could not be identified."))?
        .clone();
    let mut decoder = symphonia::default::get_codecs()
        .make_audio_decoder(&params, &AudioDecoderOptions::default())
        .map_err(unreadable)?;

    let (mut samples, mut block) = (Vec::new(), Vec::<f32>::new());
    let (mut channels, mut rate) = (0_usize, 0_u32);
    while let Some(packet) = format.next_packet().map_err(unreadable)? {
        if packet.track_id != id {
            continue;
        }
        let decoded = decoder.decode(&packet).map_err(unreadable)?;
        if channels == 0 {
            channels = decoded.spec().channels().count();
            rate = decoded.spec().rate();
            if !(1..=2).contains(&channels) {
                return Err(unsupported(format!(
                    "It has {channels} channels; only mono and stereo are supported."
                )));
            }
            if !(4_000..=384_000).contains(&rate) {
                return Err(unsupported(format!(
                    "Sample rate {rate} Hz is not supported."
                )));
            }
        }
        block.resize(decoded.samples_interleaved(), 0.0);
        decoded.copy_to_slice_interleaved(&mut block);
        // A damaged float file must not carry NaN into the mixer.
        samples.extend(block.iter().map(|s| if s.is_finite() { *s } else { 0.0 }));
        if (samples.len() / channels) as u64 > MAX_SECONDS * u64::from(rate) {
            return Err(unsupported("Longer than the 30 minute limit."));
        }
    }
    if samples.is_empty() {
        return Err(unsupported("The file holds no audio."));
    }
    Ok(Audio {
        channels: channels as u16,
        rate,
        samples,
    })
}
