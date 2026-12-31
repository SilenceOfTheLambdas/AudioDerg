//! Writers. Every export is written beside its destination, read back and
//! checked, then moved into place.

use std::collections::HashSet;
use std::fs::{self, File};
use std::io::Write;
use std::num::{NonZeroU8, NonZeroU32};
use std::path::{Path, PathBuf};

use ad_core::{ExportFormat, ExportSettings, SampleDepth};
use flacenc::component::BitRepr;
use flacenc::error::Verify;

use crate::{Audio, MediaError, Result, convert_channels, decode, resample, unsupported};

/// Integer samples. Reducing to 16 bits adds triangular dither, from a fixed
/// seed so that the same export gives the same file.
fn quantise(samples: &[f32], bits: u32) -> Vec<i32> {
    let max = ((1_i64 << (bits - 1)) - 1) as f64;
    let mut state = 0x9E37_79B9_7F4A_7C15_u64;
    let mut uniform = move || {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        (state >> 11) as f64 / (1_u64 << 53) as f64
    };
    samples
        .iter()
        .map(|&s| {
            let dither = if bits == 16 {
                uniform() - uniform()
            } else {
                0.0
            };
            (f64::from(s) * max + dither).round().clamp(-max - 1.0, max) as i32
        })
        .collect()
}

/// Plain-header WAV. Loop points go in a `smpl` chunk, which Godot reads;
/// `end` there is the last frame played.
pub fn write_wav(
    path: &Path,
    audio: &Audio,
    depth: SampleDepth,
    loop_points: Option<(u32, u32)>,
) -> Result<()> {
    let (bits, tag): (u16, u16) = match depth {
        SampleDepth::Pcm16 => (16, 1),
        SampleDepth::Pcm24 => (24, 1),
        SampleDepth::Float32 => (32, 3),
    };
    let data: Vec<u8> = match depth {
        SampleDepth::Float32 => audio.samples.iter().flat_map(|s| s.to_le_bytes()).collect(),
        _ => quantise(&audio.samples, bits.into())
            .iter()
            .flat_map(|s| s.to_le_bytes().into_iter().take(usize::from(bits / 8)))
            .collect(),
    };
    let align = audio.channels * bits / 8;
    let padding = data.len() % 2;
    let mut out = Vec::with_capacity(data.len() + 128);
    out.extend(b"RIFF\0\0\0\0WAVEfmt ");
    out.extend(16_u32.to_le_bytes());
    out.extend(tag.to_le_bytes());
    out.extend(audio.channels.to_le_bytes());
    out.extend(audio.rate.to_le_bytes());
    out.extend((audio.rate * u32::from(align)).to_le_bytes());
    out.extend(align.to_le_bytes());
    out.extend(bits.to_le_bytes());
    out.extend(b"data");
    out.extend((data.len() as u32).to_le_bytes());
    out.extend(data);
    out.resize(out.len() + padding, 0);
    if let Some((start, end)) = loop_points.filter(|(start, end)| start < end) {
        out.extend(b"smpl");
        out.extend(60_u32.to_le_bytes());
        for value in [
            0,
            0,
            1_000_000_000 / audio.rate,
            60,
            0,
            0,
            0,
            1,
            0, // header, one loop
            0,
            0,
            start,
            end - 1,
            0,
            0,
        ] {
            out.extend(u32::to_le_bytes(value));
        }
    }
    let riff = (out.len() - 8) as u32;
    out[4..8].copy_from_slice(&riff.to_le_bytes());
    let mut file = File::create(path)?;
    file.write_all(&out)?;
    file.sync_all()?;
    Ok(())
}

fn write_flac(path: &Path, audio: &Audio, depth: SampleDepth) -> Result<()> {
    let bits = match depth {
        SampleDepth::Pcm16 => 16,
        SampleDepth::Pcm24 => 24,
        SampleDepth::Float32 => return Err(unsupported("FLAC stores 16 or 24 bit only.")),
    };
    let fail = |e: String| MediaError::Verify(e);
    let config = flacenc::config::Encoder::default()
        .into_verified()
        .map_err(|e| fail(format!("{e:?}")))?;
    let quantised = quantise(&audio.samples, bits);
    let source = flacenc::source::MemSource::from_samples(
        &quantised,
        audio.channels.into(),
        bits as usize,
        audio.rate as usize,
    );
    let stream = flacenc::encode_with_fixed_block_size(&config, source, config.block_size)
        .map_err(|e| fail(format!("{e:?}")))?;
    let mut sink = flacenc::bitsink::ByteSink::new();
    stream
        .write(&mut sink)
        .map_err(|e| fail(format!("{e:?}")))?;
    let mut bytes = sink.as_slice().to_vec();
    // flacenc 0.5.1 counts the short final block in STREAMINFO's minimum block
    // size, which the FLAC format excludes; strict decoders then reject the
    // file. Bytes 8..10 are the minimum, 10..12 the maximum.
    bytes.copy_within(10..12, 8);
    let mut file = File::create(path)?;
    file.write_all(&bytes)?;
    file.sync_all()?;
    Ok(())
}

fn write_ogg(path: &Path, audio: &Audio, quality: f32) -> Result<()> {
    let fail = |e: vorbis_rs::VorbisError| MediaError::Verify(e.to_string());
    let channels = usize::from(audio.channels);
    let planes: Vec<Vec<f32>> = (0..channels)
        .map(|c| {
            audio
                .samples
                .iter()
                .skip(c)
                .step_by(channels)
                .copied()
                .collect()
        })
        .collect();
    let rate = NonZeroU32::new(audio.rate).ok_or_else(|| unsupported("No sample rate."))?;
    let count = NonZeroU8::new(audio.channels as u8).ok_or_else(|| unsupported("No channels."))?;
    let file = File::create(path)?;
    let mut builder =
        vorbis_rs::VorbisEncoderBuilder::new(rate, count, file.try_clone()?).map_err(fail)?;
    builder.bitrate_management_strategy(vorbis_rs::VorbisBitrateManagementStrategy::QualityVbr {
        target_quality: (quality / 10.0).clamp(0.0, 1.0),
    });
    let mut encoder = builder.build().map_err(fail)?;
    encoder.encode_audio_block(&planes).map_err(fail)?;
    encoder.finish().map_err(fail)?;
    file.sync_all()?;
    Ok(())
}

fn check(settings: &ExportSettings) -> Result<()> {
    let rates: &[u32] = match settings.format {
        ExportFormat::Ogg => &[22_050, 44_100, 48_000],
        _ => &[22_050, 44_100, 48_000, 96_000],
    };
    if !rates.contains(&settings.sample_rate) {
        return Err(unsupported(
            "That sample rate is not offered for this format.",
        ));
    }
    if !(1..=2).contains(&settings.channels) {
        return Err(unsupported("Export is mono or stereo."));
    }
    Ok(())
}

/// The first free name: `stem.ext`, `stem (2).ext`, …
pub fn export_path(
    folder: &Path,
    stem: &str,
    settings: &ExportSettings,
    reserved: &HashSet<PathBuf>,
) -> PathBuf {
    let extension = match settings.format {
        ExportFormat::Wav => "wav",
        ExportFormat::Flac => "flac",
        ExportFormat::Ogg => "ogg",
    };
    let stem = safe_stem(stem);
    let mut path = folder.join(format!("{stem}.{extension}"));
    let mut number = 2;
    while !settings.replace && (reserved.contains(&path) || path.symlink_metadata().is_ok()) {
        path = folder.join(format!("{stem} ({number}).{extension}"));
        number += 1;
    }
    path
}

/// Keep a file name usable on any system.
fn safe_stem(stem: &str) -> String {
    let cleaned: String = stem
        .chars()
        .map(|c| {
            if c.is_control() || r#"/\:*?"<>|"#.contains(c) {
                '_'
            } else {
                c
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches(|c: char| c.is_whitespace() || c == '.' || c == '_');
    let short: String = trimmed.chars().take(120).collect();
    if short.is_empty() {
        "sound".into()
    } else {
        short
    }
}

/// Convert, encode, verify and place one file. `loop_points` are frames of
/// `audio`. Returns where it was written.
pub fn export(
    audio: &Audio,
    loop_points: Option<(u32, u32)>,
    settings: &ExportSettings,
    folder: &Path,
    stem: &str,
) -> Result<PathBuf> {
    check(settings)?;
    let mut out = resample(
        &convert_channels(audio, settings.channels),
        settings.sample_rate,
    )?;
    if let Some(target) = settings.normalize_db {
        out = crate::apply(&out, &[ad_core::EditOp::Normalize { peak_db: target }]);
    }
    let scale =
        |frame: u32| (u64::from(frame) * u64::from(out.rate) / u64::from(audio.rate.max(1))) as u32;
    let loop_points = loop_points.map(|(a, b)| (scale(a), scale(b).min(out.frames() as u32)));

    fs::create_dir_all(folder)?;
    let target = export_path(folder, stem, settings, &HashSet::new());
    let stem = safe_stem(stem);
    let extension = target
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or_default();
    let temporary = folder.join(format!(".{stem}.part.{extension}"));
    let result = (|| {
        match settings.format {
            ExportFormat::Wav => write_wav(&temporary, &out, settings.depth, loop_points)?,
            ExportFormat::Flac => write_flac(&temporary, &out, settings.depth)?,
            ExportFormat::Ogg => write_ogg(&temporary, &out, settings.quality)?,
        }
        let written = decode(&temporary)?;
        let want = (out.rate, out.channels, out.frames());
        let got = (written.rate, written.channels, written.frames());
        if want != got {
            return Err(MediaError::Verify(format!(
                "expected {want:?}, got {got:?}"
            )));
        }
        fs::rename(&temporary, &target)?;
        Ok(target.clone())
    })();
    if result.is_err() {
        // Ignored: the original error matters more.
        let _ = fs::remove_file(&temporary);
    }
    result
}
