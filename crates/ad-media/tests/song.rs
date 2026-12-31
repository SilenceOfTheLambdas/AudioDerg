use std::sync::Arc;

use ad_core::{
    ClipSource, ComposeRequest, Instrument, Mood, Note, Part, Pattern, Scale, Song, SongClip, Track,
};
use ad_dsp::{DrumVoice, render_drum, render_note, synth_presets};
use ad_media::{
    Audio, PartCache, Sounds, add_loop, compose, mix, mix_region, mix_with, pattern_frames,
    render_pattern,
};

type Result = std::result::Result<(), Box<dyn std::error::Error>>;

fn pattern(instrument: Instrument, notes: Vec<Note>) -> Pattern {
    Pattern {
        id: "p".into(),
        name: "A".into(),
        bars: 1,
        swing: 0.0,
        seed: None,
        parts: vec![Part {
            name: "x".into(),
            instrument,
            notes,
            locked: false,
        }],
    }
}

fn hit(step: u16) -> Note {
    Note {
        step,
        length: 1,
        pitch: 60,
        velocity: 1.0,
        chance: None,
        roll: None,
    }
}

fn clip(source: ClipSource, start: u32, length: u32) -> SongClip {
    SongClip {
        id: "c".into(),
        source,
        start,
        source_in: 0,
        length,
        gain_db: 0.0,
        fade_in: 0,
        fade_out: 0,
    }
}

fn track(clips: Vec<SongClip>) -> Track {
    Track {
        id: "t".into(),
        name: "T".into(),
        color: "#fff".into(),
        gain_db: 0.0,
        pan: 0.0,
        mute: false,
        solo: false,
        clips,
    }
}

fn constant(value: f32, frames: usize) -> Sounds {
    Sounds::from([(
        "a".to_string(),
        Arc::new(Audio {
            channels: 1,
            rate: 48_000,
            samples: vec![value; frames],
        }),
    )])
}

fn asset() -> ClipSource {
    ClipSource::Asset { id: "a".into() }
}

fn first_sound(samples: &[f32]) -> Option<usize> {
    samples.iter().position(|&s| s != 0.0)
}

#[test]
fn every_voice_and_patch_makes_bounded_repeatable_sound() {
    for voice in DrumVoice::ALL {
        let a = render_drum(voice);
        assert_eq!(a, render_drum(voice));
        let peak = a.iter().fold(0.0_f32, |m, s| m.max(s.abs()));
        assert!(peak > 0.1 && peak <= 0.967, "{voice:?} {peak}");
    }
    for preset in synth_presets() {
        let a = render_note(&preset.patch, 57, 12_000, 1.0);
        assert_eq!(a, render_note(&preset.patch, 57, 12_000, 1.0));
        let peak = a.iter().fold(0.0_f32, |m, s| m.max(s.abs()));
        assert!(peak > 0.03 && peak < 1.0, "{} {peak}", preset.name);
        assert!(
            a.last().is_some_and(|s| s.abs() < 0.001),
            "{} ends silent",
            preset.name
        );
    }
}

#[test]
fn a_synth_plays_the_note_it_is_given() {
    let mut patch = synth_presets()[1].patch.clone();
    patch.wave = ad_dsp::Source::Sine;
    patch.sub = 0.0;
    patch.drive = 0.0;
    let out = render_note(&patch, 69, 48_000, 1.0);
    let crossings = out[..48_000]
        .windows(2)
        .filter(|w| w[0] <= 0.0 && w[1] > 0.0)
        .count();
    assert!((439..=441).contains(&crossings), "{crossings}");
}

#[test]
fn steps_land_on_the_beat_swing_delays_and_tails_wrap() {
    let kick = Instrument::Drum {
        voice: DrumVoice::Kick,
    };
    let empty = Sounds::new();
    let mut p = pattern(kick.clone(), vec![hit(4)]);
    let out = render_pattern(&p, 120.0, 4, &empty);
    assert_eq!(out.frames(), 96_000);
    assert_eq!(pattern_frames(&p, 120.0, 3), 72_000);
    let straight = first_sound(&out.samples).unwrap_or(0);
    assert!((24_000..24_100).contains(&straight), "{straight}");

    p.swing = 1.0;
    p.parts[0].notes = vec![hit(1)];
    let swung = first_sound(&render_pattern(&p, 120.0, 4, &empty).samples).unwrap_or(0);
    assert!((7_980..8_100).contains(&swung), "{swung}");

    // A hit on the last step rings on into the start of the next pass.
    let wrapped = render_pattern(&pattern(kick, vec![hit(15)]), 120.0, 4, &empty);
    assert!(wrapped.samples[..1000].iter().any(|&s| s != 0.0));
}

#[test]
fn a_wide_patch_makes_the_pattern_stereo_without_raising_it() {
    let empty = Sounds::new();
    let mut patch = synth_presets()[0].patch.clone();
    patch.voices = 5;
    let synth = |patch: &ad_dsp::SynthPatch| Instrument::Synth {
        patch: patch.clone(),
    };
    let loudness = |patch: &ad_dsp::SynthPatch| {
        let mut p = pattern(synth(patch), vec![hit(0)]);
        p.parts[0].notes[0].length = 16;
        let channels = render_pattern(&p, 120.0, 4, &empty).channels;
        let song = Song {
            patterns: vec![p],
            tracks: vec![track(vec![clip(
                ClipSource::Pattern { id: "p".into() },
                0,
                96_000,
            )])],
            ..Song::default()
        };
        let out = mix(&song, &empty).samples;
        let power = out.iter().map(|s| f64::from(s * s)).sum::<f64>() / out.len() as f64;
        (channels, 10.0 * power.log10())
    };
    let (one, narrow) = loudness(&patch);
    patch.width = 1.0;
    let (two, wide) = loudness(&patch);
    assert_eq!((one, two), (1, 2));
    assert!((narrow - wide).abs() < 3.0, "{narrow} {wide}");
}

#[test]
fn pattern_clips_repeat_and_follow_the_tempo() {
    let mut song = Song {
        patterns: vec![pattern(
            Instrument::Sample {
                asset_id: "a".into(),
            },
            vec![hit(0)],
        )],
        tracks: vec![track(vec![clip(
            ClipSource::Pattern { id: "p".into() },
            0,
            192_000,
        )])],
        ..Song::default()
    };
    let out = mix(&song, &constant(0.5, 10));
    assert!(out.samples[0] > 0.0 && out.samples[96_000 * 2] > 0.0);
    assert_eq!(out.samples[50_000 * 2], 0.0);
    song.tempo = 60.0;
    assert_eq!(mix(&song, &constant(0.5, 10)).samples[96_000 * 2], 0.0);
}

#[test]
fn gain_pan_mute_solo_fades_and_master() {
    let base = Song {
        tracks: vec![
            track(vec![clip(asset(), 0, 100)]),
            track(vec![clip(asset(), 0, 100)]),
        ],
        ..Song::default()
    };
    let at = |song: &Song| {
        let out = mix(song, &constant(0.5, 100));
        (out.samples[100], out.samples[101])
    };
    let centre = 0.5 * std::f32::consts::FRAC_1_SQRT_2;
    let close = |a: f32, b: f32| (a - b).abs() < 1e-5;
    let (l, r) = at(&base);
    assert!(close(l, 2.0 * centre) && close(r, 2.0 * centre));

    let mut song = base.clone();
    song.tracks[0].mute = true;
    song.tracks[1].pan = -1.0;
    let (l, r) = at(&song);
    assert!(close(l, 0.5) && close(r, 0.0), "{l} {r}");

    let mut song = base.clone();
    song.tracks[0].solo = true;
    song.tracks[0].gain_db = -6.0206;
    assert!(close(at(&song).0, centre / 2.0));
    song.tracks[0].mute = true;
    assert_eq!(at(&song), (0.0, 0.0), "mute wins over solo");

    let mut song = base.clone();
    song.master_db = -60.0;
    assert_eq!(at(&song), (0.0, 0.0));

    let mut song = base;
    song.tracks.truncate(1);
    song.tracks[0].clips[0].fade_in = 10;
    song.tracks[0].clips[0].fade_out = 10;
    let out = mix(&song, &constant(0.5, 100));
    assert_eq!((out.samples[0], out.samples[99 * 2]), (0.0, 0.0));
}

#[test]
fn invalid_songs_are_refused() {
    let overlapping = Song {
        tracks: vec![track(vec![clip(asset(), 0, 100), clip(asset(), 50, 100)])],
        ..Song::default()
    };
    assert!(overlapping.validated().is_err());
    let endless = Song {
        tracks: vec![track(vec![clip(asset(), u32::MAX - 5, 100)])],
        ..Song::default()
    };
    assert!(endless.validated().is_err());
    let wild = Song {
        tempo: f64::NAN,
        key: 40,
        ..Song::default()
    };
    assert!(
        wild.validated()
            .is_ok_and(|s| s.tempo == 120.0 && s.key == 4)
    );
}

#[test]
fn the_generator_is_seeded_stays_in_key_and_loops() -> Result {
    for mood in [
        Mood::Calm,
        Mood::Tense,
        Mood::Heroic,
        Mood::Mysterious,
        Mood::Upbeat,
        Mood::Melancholy,
    ] {
        for (scale, beats) in [(Scale::Minor, 4), (Scale::MajorPentatonic, 3)] {
            let request = ComposeRequest {
                mood,
                bars: 6,
                seed: 42,
            };
            let lines = compose(request, 2, scale, beats);
            assert_eq!(
                lines.iter().map(|l| l.track).collect::<Vec<_>>(),
                ["Drums", "Bass", "Harmony", "Melody"]
            );
            let again = compose(request, 2, scale, beats);
            for (line, same) in lines.iter().zip(&again) {
                assert_eq!(line.patterns, same.patterns);
                assert_eq!(
                    line.patterns.iter().map(|p| p.bars).collect::<Vec<_>>(),
                    [4, 2]
                );
            }
            let other = compose(
                ComposeRequest {
                    seed: 43,
                    ..request
                },
                2,
                scale,
                beats,
            );
            assert!(
                lines
                    .iter()
                    .zip(&other)
                    .any(|(a, b)| a.patterns[0].parts != b.patterns[0].parts)
            );
            // The melody uses only notes of the chosen scale.
            for note in lines[3].patterns.iter().flat_map(|p| &p.parts[0].notes) {
                let above = (note.pitch + 12 - 2) % 12;
                assert!(scale.steps().contains(&above), "{mood:?} {above}");
                assert!(u32::from(note.step) < lines[3].patterns[0].steps(beats));
            }
            let empty = Song {
                beats_per_bar: beats,
                key: 2,
                scale,
                ..Song::default()
            };
            let song = add_loop(&empty, request)?;
            let out = mix(&song, &Sounds::new());
            let peak = out.samples.iter().fold(0.0_f32, |m, s| m.max(s.abs()));
            assert!(peak > 0.05 && peak < 1.0, "{mood:?} {peak}");
        }
    }
    Ok(())
}

#[test]
fn a_second_loop_follows_the_first_on_the_same_tracks() -> Result {
    let request = ComposeRequest {
        mood: Mood::Upbeat,
        bars: 4,
        seed: 7,
    };
    let first = add_loop(&Song::default(), request)?;
    let second = add_loop(&first, request)?;
    assert_eq!(second.tracks.len(), 4);
    assert_eq!(second.patterns.len(), 8);
    assert_eq!(second.loop_region, Some((384_000, 768_000)));
    assert!(second.tracks.iter().all(|t| t.clips.len() == 2));
    Ok(())
}

/// Every edit re-mixes the arrangement, so this has to stay quick.
#[test]
fn a_sixteen_bar_loop_mixes_quickly() -> Result {
    let request = ComposeRequest {
        mood: Mood::Upbeat,
        bars: 16,
        seed: 1,
    };
    let song = add_loop(&Song::default(), request)?;
    let started = std::time::Instant::now();
    let out = mix(&song, &Sounds::new());
    let took = started.elapsed();
    println!(
        "mixed {:.0} s of audio in {took:?}",
        out.frames() as f64 / 48_000.0
    );
    assert!(took.as_secs() < 5, "{took:?}");
    Ok(())
}

#[test]
fn a_loop_region_can_wrap_what_rings_past_its_end() {
    let song = Song {
        tracks: vec![track(vec![clip(asset(), 80, 40)])],
        ..Song::default()
    };
    let sounds = constant(0.5, 40);
    let cut = mix_region(&song, &sounds, (0, 100), false);
    assert_eq!(cut.frames(), 100);
    assert!(cut.samples[0] == 0.0 && cut.samples[99 * 2] > 0.0);
    let wrapped = mix_region(&song, &sounds, (0, 100), true);
    assert!(wrapped.samples[19 * 2] > 0.0 && wrapped.samples[20 * 2] == 0.0);
}

#[test]
fn chords_on_the_wide_patches_stay_near_the_same_loudness() {
    // The first eight are older; two of them are basses, not for chords.
    for preset in synth_presets().into_iter().skip(8) {
        let chord = [57, 60, 64]
            .map(|pitch| Note {
                step: 0,
                length: 12,
                pitch,
                velocity: 0.8,
                chance: None,
                roll: None,
            })
            .to_vec();
        let patch = preset.patch;
        let out = render_pattern(
            &pattern(Instrument::Synth { patch }, chord),
            120.0,
            4,
            &Sounds::new(),
        );
        let peak = out.samples.iter().fold(0.0_f32, |m, s| m.max(s.abs()));
        let power = out.samples.iter().map(|s| f64::from(s * s)).sum::<f64>();
        let level = 10.0 * (power / out.samples.len() as f64).log10();
        println!("{:<12} peak {peak:.2}  level {level:.1} dB", preset.name);
        assert!(peak < 1.4, "{} {peak}", preset.name);
        assert!((-26.0..-12.0).contains(&level), "{} {level}", preset.name);
    }
}

#[test]
fn a_change_synthesises_only_what_it_touched() -> Result {
    let request = ComposeRequest {
        mood: Mood::Upbeat,
        bars: 4,
        seed: 7,
    };
    let mut song = add_loop(&Song::default(), request)?;
    let empty = Sounds::new();
    let cache = PartCache::default();
    let same = |song: &Song, cache: &PartCache| {
        mix_with(song, &empty, cache).samples == mix(song, &empty).samples
    };
    assert!(same(&song, &cache));
    let first = cache.renders();
    assert!(first > 1);

    // The faders and the clips only mix.
    song.tracks[0].gain_db -= 6.0;
    song.tracks[0].pan = 0.5;
    song.tracks[1].mute = true;
    song.tracks[0].clips[0].start += 4_800;
    song.master_db = -3.0;
    assert!(same(&song, &cache));
    assert_eq!(cache.renders(), first);

    // A note changes one part.
    let note = song
        .patterns
        .iter_mut()
        .flat_map(|p| &mut p.parts)
        .find_map(|part| part.notes.first_mut())
        .ok_or("a loop has notes")?;
    note.velocity *= 0.5;
    assert!(same(&song, &cache));
    assert_eq!(cache.renders(), first + 1);

    // A new tempo changes all of them.
    song.tempo += 1.0;
    assert!(same(&song, &cache));
    assert_eq!(cache.renders(), 2 * first + 1);
    Ok(())
}

#[test]
fn a_roll_adds_hits_and_a_chance_is_decided_by_the_seed() {
    let kick = Instrument::Drum {
        voice: DrumVoice::Kick,
    };
    let empty = Sounds::new();
    let render = |p: &Pattern| render_pattern(p, 120.0, 4, &empty).samples;

    // Two hits, half a step apart: the second is the same kick 3,000 later.
    let once = pattern(kick.clone(), vec![hit(0)]);
    let mut twice = once.clone();
    twice.parts[0].notes[0].roll = Some(2);
    let (one, two) = (render(&once), render(&twice));
    assert_eq!(one[..3000], two[..3000]);
    assert!((two[3100] - (one[3100] + one[100])).abs() < 1e-6);

    let mut maybe = pattern(kick, (0..16).map(hit).collect());
    for note in &mut maybe.parts[0].notes {
        note.chance = Some(0.5);
    }
    let first = render(&maybe);
    assert_eq!(first, render(&maybe), "the same every time");
    let differs = (1..8).any(|seed| {
        maybe.seed = Some(seed);
        render(&maybe) != first
    });
    assert!(differs, "another seed chooses other notes");

    for note in &mut maybe.parts[0].notes {
        note.chance = Some(0.0);
    }
    assert!(render(&maybe).iter().all(|&s| s == 0.0));
}
