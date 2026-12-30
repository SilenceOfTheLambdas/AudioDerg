use std::path::Path;

use ad_core::{EditOp, ExportFormat, ExportSettings, FadeCurve, SampleDepth};
use ad_media::{Audio, Pyramid, apply, decode, export, resample};

type Result = std::result::Result<(), Box<dyn std::error::Error>>;

/// A different tone per channel, so swapped channels show.
fn tone(rate: u32, channels: u16, frames: usize) -> Audio {
    let samples = (0..frames)
        .flat_map(|i| {
            let t = i as f32 / rate as f32;
            (0..channels).map(move |c| {
                let (f, a) = if c == 0 { (440.0, 0.5) } else { (660.0, 0.25) };
                a * (std::f32::consts::TAU * f * t).sin()
            })
        })
        .collect();
    Audio {
        channels,
        rate,
        samples,
    }
}

fn settings(format: ExportFormat) -> ExportSettings {
    ExportSettings {
        format,
        sample_rate: 48_000,
        depth: SampleDepth::Pcm16,
        quality: 6.0,
        channels: 2,
        normalize_db: None,
        folder: String::new(),
        name_template: String::new(),
        replace: false,
    }
}

fn worst(a: &[f32], b: &[f32]) -> f32 {
    a.iter().zip(b).fold(0.0, |m, (x, y)| m.max((x - y).abs()))
}

#[test]
fn every_format_rate_depth_and_channel_count_reads_back() -> Result {
    let dir = tempfile::tempdir()?;
    let source = tone(48_000, 2, 4800);
    use ExportFormat::{Flac, Ogg, Wav};
    use SampleDepth::{Float32, Pcm16, Pcm24};
    let cases = [
        (Wav, Pcm16),
        (Wav, Pcm24),
        (Wav, Float32),
        (Flac, Pcm16),
        (Flac, Pcm24),
        (Ogg, Pcm16),
    ];
    for (format, depth) in cases {
        for rate in [22_050, 44_100, 48_000, 96_000] {
            if format == Ogg && rate == 96_000 {
                continue;
            }
            for channels in [1, 2] {
                let spec = ExportSettings {
                    sample_rate: rate,
                    depth,
                    channels,
                    ..settings(format)
                };
                let path = export(&source, None, &spec, dir.path(), "tone")?;
                let back = decode(&path)?;
                assert_eq!(
                    (back.rate, back.channels),
                    (rate, channels),
                    "{format:?} {depth:?}"
                );
                assert_eq!(back.frames(), (4800 * rate as usize).div_ceil(48_000));
                if rate == 48_000 && channels == 2 {
                    let limit = match (format, depth) {
                        (Ogg, _) => 0.05,
                        (_, Pcm16) => 2.0 / 30_000.0,
                        _ => 1e-6,
                    };
                    assert!(
                        worst(&back.samples, &source.samples) <= limit,
                        "{format:?} {depth:?}"
                    );
                }
            }
        }
    }
    Ok(())
}

#[test]
fn resampling_keeps_the_signal_in_place() -> Result {
    let low = resample(&tone(44_100, 1, 44_100), 48_000)?;
    assert_eq!(low.frames(), 48_000);
    // Away from the ends the result matches the same tone made at 48 kHz, to
    // within the one sample the resampler's delay can be rounded by.
    let ideal = tone(48_000, 1, 48_000);
    assert!(worst(&low.samples[2000..46_000], &ideal.samples[2000..46_000]) < 0.035);
    Ok(())
}

#[test]
fn imports_the_mp3_fixture() -> Result {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/fixtures/tone.mp3");
    let audio = decode(&path)?;
    assert_eq!((audio.rate, audio.channels), (44_100, 1));
    assert!(
        (11_000..=14_000).contains(&audio.frames()),
        "{}",
        audio.frames()
    );
    Ok(())
}

#[test]
fn rejects_what_it_cannot_use() -> Result {
    let dir = tempfile::tempdir()?;
    let junk = dir.path().join("junk.wav");
    std::fs::write(&junk, b"not audio at all")?;
    assert!(decode(&junk).is_err());
    let mut surround = Vec::from(*b"RIFF\x30\0\0\0WAVEfmt \x10\0\0\0\x01\0\x06\0");
    surround.extend(48_000_u32.to_le_bytes());
    surround.extend(576_000_u32.to_le_bytes());
    surround.extend(b"\x0c\0\x10\0data\x0c\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0");
    std::fs::write(&junk, surround)?;
    let reason = decode(&junk)
        .err()
        .map(|e| e.to_string())
        .unwrap_or_default();
    assert!(reason.contains("channels"), "{reason}");
    let spec = ExportSettings {
        sample_rate: 96_000,
        ..settings(ExportFormat::Ogg)
    };
    assert!(export(&tone(48_000, 1, 10), None, &spec, dir.path(), "x").is_err());
    Ok(())
}

#[test]
fn never_overwrites_unless_told_to_and_leaves_no_partial_files() -> Result {
    let dir = tempfile::tempdir()?;
    let audio = tone(48_000, 1, 100);
    let spec = settings(ExportFormat::Wav);
    let first = export(&audio, None, &spec, dir.path(), "../a/b")?;
    let second = export(&audio, None, &spec, dir.path(), "../a/b")?;
    assert_eq!(first, dir.path().join("a_b.wav"));
    assert_eq!(second, dir.path().join("a_b (2).wav"));
    let replace = ExportSettings {
        replace: true,
        ..spec
    };
    assert_eq!(export(&audio, None, &replace, dir.path(), "a_b")?, first);
    assert_eq!(std::fs::read_dir(dir.path())?.count(), 2);
    Ok(())
}

#[test]
fn wav_loop_points_follow_the_rate() -> Result {
    let dir = tempfile::tempdir()?;
    let spec = ExportSettings {
        sample_rate: 96_000,
        ..settings(ExportFormat::Wav)
    };
    let path = export(
        &tone(48_000, 2, 1000),
        Some((100, 900)),
        &spec,
        dir.path(),
        "loop",
    )?;
    let bytes = std::fs::read(path)?;
    let at = bytes
        .windows(4)
        .position(|w| w == b"smpl")
        .ok_or("no smpl chunk")?;
    let word = |i: usize| -> std::result::Result<u32, std::array::TryFromSliceError> {
        Ok(u32::from_le_bytes(
            bytes[at + 8 + i * 4..at + 12 + i * 4].try_into()?,
        ))
    };
    assert_eq!((word(11)?, word(12)?), (200, 1799));
    Ok(())
}

#[test]
fn edits_do_what_they_say_and_leave_the_source_alone() {
    let source = Audio {
        channels: 2,
        rate: 48_000,
        samples: (0..20).map(|i| i as f32 / 40.0).collect(),
    };
    let before = source.clone();
    let trimmed = apply(&source, &[EditOp::Trim { start: 2, end: 5 }]);
    assert_eq!(trimmed.samples, source.samples[4..10]);
    let reversed = apply(&trimmed, &[EditOp::Reverse]);
    assert_eq!(reversed.samples[..2], trimmed.samples[4..]);
    let normal = apply(&source, &[EditOp::Normalize { peak_db: 0.0 }]);
    assert!((normal.samples[19] - 1.0).abs() < 1e-6);
    let quieter = apply(&source, &[EditOp::Gain { db: -6.0206 }]);
    assert!((quieter.samples[19] - source.samples[19] / 2.0).abs() < 1e-5);
    let faded = apply(
        &source,
        &[
            EditOp::FadeIn {
                frames: 4,
                curve: FadeCurve::Linear,
            },
            EditOp::FadeOut {
                frames: 4,
                curve: FadeCurve::EqualPower,
            },
        ],
    );
    assert_eq!(&faded.samples[..2], &[0.0, 0.0]);
    assert_eq!(&faded.samples[18..], &[0.0, 0.0]);
    assert_eq!(faded.samples[10], source.samples[10]);
    // Nonsense values are clamped rather than failing.
    assert_eq!(
        apply(&source, &[EditOp::Trim { start: 900, end: 2 }]).frames(),
        0
    );
    assert_eq!(source, before);
}

#[test]
fn peaks_cover_the_range_at_any_zoom() {
    let mut audio = Audio {
        channels: 1,
        rate: 48_000,
        samples: vec![0.0; 100_000],
    };
    audio.samples[70_000] = 0.9;
    let pyramid = Pyramid::new(&audio);
    for (start, end, buckets) in [(0, 100_000, 100), (69_000, 71_000, 500), (0, 100_000, 8192)] {
        let peaks = pyramid.query(&audio.samples, start, end, buckets);
        let max = peaks.channels[0].iter().fold(0.0_f32, |m, &v| m.max(v));
        assert_eq!(max, 0.9, "{start}..{end} in {buckets}");
        assert_eq!(peaks.channels[0].len(), buckets * 2);
    }
}
