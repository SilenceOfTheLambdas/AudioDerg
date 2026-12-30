//! S5: do the chosen encoders produce files that decode correctly?
use std::error::Error;
use std::fs::File;
use std::io::{Cursor, Write};
use std::num::{NonZeroU8, NonZeroU32};

use flacenc::component::BitRepr;
use flacenc::error::Verify;
use symphonia::core::codecs::audio::AudioDecoderOptions;
use symphonia::core::formats::{FormatOptions, TrackType, probe::Hint};
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;

type R<T> = Result<T, Box<dyn Error>>;

/// Interleaved test signal: different tone per channel so swaps are visible.
fn signal(rate: u32, channels: usize) -> Vec<f32> {
    (0..rate)
        .flat_map(|i| {
            let t = i as f32 / rate as f32;
            (0..channels).map(move |c| {
                let (f, a) = if c == 0 { (440.0, 0.5) } else { (660.0, 0.25) };
                a * (std::f32::consts::TAU * f * t).sin()
            })
        })
        .collect()
}

fn quantise(x: &[f32], bits: u32) -> Vec<i32> {
    let max = ((1_i64 << (bits - 1)) - 1) as f32;
    x.iter().map(|s| (s * max).round() as i32).collect()
}

/// Plain-header WAV (format tag 1 = integer PCM, 3 = float). hound writes the
/// extensible header (0xFFFE) above 16 bits, which Godot 4.8 refuses to import.
fn wav(path: &str, x: &[f32], rate: u32, channels: u16, bits: u16) -> R<()> {
    let data: Vec<u8> = match bits {
        16 => quantise(x, 16)
            .iter()
            .flat_map(|s| (*s as i16).to_le_bytes())
            .collect(),
        24 => quantise(x, 24)
            .iter()
            .flat_map(|s| s.to_le_bytes().into_iter().take(3))
            .collect(),
        32 => x.iter().flat_map(|s| s.to_le_bytes()).collect(),
        _ => return Err("unsupported bit depth".into()),
    };
    let align = channels * bits / 8;
    let mut out = Vec::from(*b"RIFF");
    out.extend((36 + data.len() as u32).to_le_bytes());
    out.extend(b"WAVEfmt ");
    out.extend(16_u32.to_le_bytes());
    out.extend((if bits == 32 { 3_u16 } else { 1 }).to_le_bytes());
    out.extend(channels.to_le_bytes());
    out.extend(rate.to_le_bytes());
    out.extend((rate * u32::from(align)).to_le_bytes());
    out.extend(align.to_le_bytes());
    out.extend(bits.to_le_bytes());
    out.extend(b"data");
    out.extend((data.len() as u32).to_le_bytes());
    out.extend(data);
    std::fs::write(path, out)?;
    Ok(())
}

/// Append a `smpl` chunk with one forward loop. `end` is the last frame played.
fn add_loop(path: &str, rate: u32, start: u32, end: u32) -> R<()> {
    let mut data = std::fs::read(path)?;
    let mut body = Vec::new();
    for v in [
        0,
        0,
        1_000_000_000 / rate,
        60,
        0,
        0,
        0,
        1,
        0,
        /* loop */ 0,
        0,
        start,
        end,
        0,
        0,
    ] {
        body.extend_from_slice(&u32::to_le_bytes(v));
    }
    data.extend_from_slice(b"smpl");
    data.extend_from_slice(&(body.len() as u32).to_le_bytes());
    data.extend_from_slice(&body);
    let riff = (data.len() - 8) as u32;
    data[4..8].copy_from_slice(&riff.to_le_bytes());
    std::fs::write(path, data)?;
    Ok(())
}

fn flac(path: &str, x: &[f32], rate: u32, channels: usize, bits: u32) -> R<()> {
    let config = flacenc::config::Encoder::default()
        .into_verified()
        .map_err(|e| format!("{e:?}"))?;
    let q = quantise(x, bits);
    let source =
        flacenc::source::MemSource::from_samples(&q, channels, bits as usize, rate as usize);
    let stream = flacenc::encode_with_fixed_block_size(&config, source, config.block_size)
        .map_err(|e| format!("{e:?}"))?;
    let mut sink = flacenc::bitsink::ByteSink::new();
    stream.write(&mut sink).map_err(|e| format!("{e:?}"))?;
    let mut bytes = sink.as_slice().to_vec();
    // flacenc 0.5.1 counts the short final block in STREAMINFO's minimum block
    // size, which the FLAC format excludes; symphonia then rejects the file.
    // Bytes 8..10 are the minimum, 10..12 the maximum.
    bytes.copy_within(10..12, 8);
    File::create(path)?.write_all(&bytes)?;
    Ok(())
}

fn ogg(path: &str, x: &[f32], rate: u32, channels: usize) -> R<()> {
    let planes: Vec<Vec<f32>> = (0..channels)
        .map(|c| x.iter().skip(c).step_by(channels).copied().collect())
        .collect();
    let mut enc = vorbis_rs::VorbisEncoderBuilder::new(
        NonZeroU32::new(rate).ok_or("rate")?,
        NonZeroU8::new(channels as u8).ok_or("channels")?,
        File::create(path)?,
    )?
    .build()?;
    enc.encode_audio_block(&planes)?;
    enc.finish()?;
    Ok(())
}

fn decode(path: &str) -> R<(u32, usize, Vec<f32>)> {
    let data = std::fs::read(path)?;
    let step = |s: &str| {
        if std::env::var_os("TRACE").is_some() {
            eprintln!("  {path}: {s}");
        }
    };
    let mss = MediaSourceStream::new(Box::new(Cursor::new(data)), Default::default());
    let mut format = symphonia::default::get_probe().probe(
        &Hint::new(),
        mss,
        FormatOptions::default(),
        MetadataOptions::default(),
    )?;
    step("probed");
    let track = format.default_track(TrackType::Audio).ok_or("no track")?;
    let params = track
        .codec_params
        .as_ref()
        .and_then(|p| p.audio())
        .ok_or("no params")?
        .clone();
    let id = track.id;
    let mut decoder = symphonia::default::get_codecs()
        .make_audio_decoder(&params, &AudioDecoderOptions::default())?;
    let (mut all, mut block) = (Vec::new(), Vec::<f32>::new());
    step("decoder ready");
    while let Some(packet) = format.next_packet()? {
        if packet.track_id != id {
            continue;
        }
        step(&format!("packet, {} samples so far", all.len()));
        let buf = decoder.decode(&packet)?;
        block.resize(buf.samples_interleaved(), 0.0);
        buf.copy_to_slice_interleaved(&mut block);
        all.extend_from_slice(&block);
    }
    let channels = params.channels.as_ref().ok_or("no channels")?.count();
    Ok((params.sample_rate.ok_or("no rate")?, channels, all))
}

fn main() -> R<()> {
    // `s5-codecs check FILE...` only decodes the given files.
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.first().is_some_and(|a| a == "check") {
        for path in &args[1..] {
            match decode(path) {
                Ok((rate, ch, x)) => println!("{path}: ok, {rate} Hz, {} frames", x.len() / ch),
                Err(e) => println!("{path}: {e}"),
            }
        }
        return Ok(());
    }
    std::fs::create_dir_all("out")?;
    let (s48, m22, s96) = (signal(48_000, 2), signal(22_050, 1), signal(96_000, 2));
    wav("out/wav16.wav", &s48, 48_000, 2, 16)?;
    wav("out/wav24.wav", &s48, 48_000, 2, 24)?;
    wav("out/wav32f.wav", &s48, 48_000, 2, 32)?;
    wav("out/wav16_mono22.wav", &m22, 22_050, 1, 16)?;
    wav("out/wav24_96k.wav", &s96, 96_000, 2, 24)?;
    wav("out/wav16_loop.wav", &s48, 48_000, 2, 16)?;
    add_loop("out/wav16_loop.wav", 48_000, 12_000, 35_999)?;
    flac("out/flac16.flac", &s48, 48_000, 2, 16)?;
    flac("out/flac24.flac", &s48, 48_000, 2, 24)?;
    ogg("out/vorbis.ogg", &s48, 48_000, 2)?;
    ogg("out/vorbis_mono22.ogg", &m22, 22_050, 1)?;

    let cases: [(&str, u32, usize, &[f32], f32); 10] = [
        ("wav16.wav", 48_000, 2, &s48, 1.0 / 16_000.0),
        ("wav24.wav", 48_000, 2, &s48, 1e-6),
        ("wav32f.wav", 48_000, 2, &s48, 0.0),
        ("wav16_mono22.wav", 22_050, 1, &m22, 1.0 / 16_000.0),
        ("wav24_96k.wav", 96_000, 2, &s96, 1e-6),
        ("wav16_loop.wav", 48_000, 2, &s48, 1.0 / 16_000.0),
        ("flac16.flac", 48_000, 2, &s48, 1.0 / 16_000.0),
        ("flac24.flac", 48_000, 2, &s48, 1e-6),
        ("vorbis.ogg", 48_000, 2, &s48, 0.05),
        ("vorbis_mono22.ogg", 22_050, 1, &m22, 0.05),
    ];
    let mut failures = 0;
    for (name, rate, ch, want, tolerance) in cases {
        let (got_rate, got_ch, got) = match decode(&format!("out/{name}")) {
            Ok(v) => v,
            Err(e) => {
                failures += 1;
                println!("FAIL {name}: {e}");
                continue;
            }
        };
        let max_err = got
            .iter()
            .zip(want)
            .fold(0.0_f32, |m, (a, b)| m.max((a - b).abs()));
        let ok =
            got_rate == rate && got_ch == ch && got.len() == want.len() && max_err <= tolerance;
        failures += u32::from(!ok);
        println!(
            "{} {name}: {got_rate} Hz, {got_ch} ch, {} frames (want {}), max error {max_err:.6}",
            if ok { "PASS" } else { "FAIL" },
            got.len() / got_ch,
            want.len() / ch
        );
    }
    if failures > 0 {
        return Err(format!("{failures} codec cases failed").into());
    }
    Ok(())
}
