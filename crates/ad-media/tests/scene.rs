#![allow(clippy::unwrap_used)]

use ad_core::{ClipSource, ComposeRequest, Mood, Role, Scene, SceneRequest, Song};
use ad_media::{
    NoteCache, Sounds, add_loop, add_scene, blend, events, mix, render_scene, voicings, write_scene,
};

const MOODS: [Mood; 6] = [
    Mood::Calm,
    Mood::Tense,
    Mood::Heroic,
    Mood::Mysterious,
    Mood::Upbeat,
    Mood::Melancholy,
];

const LOOP: ComposeRequest = ComposeRequest {
    mood: Mood::Heroic,
    bars: 8,
    seed: 1,
};

fn request(mood: Mood, seed: u32) -> SceneRequest {
    SceneRequest {
        mood,
        key: 2,
        secs: 30.0,
        looped: true,
        seed,
    }
}

/// Short enough to render many times in a test.
fn small(mood: Mood) -> Scene {
    let mut scene = write_scene(request(mood, 3)).unwrap();
    scene.tempo = 160.0;
    scene.bars = 4;
    scene.chord_bars = 1;
    for layer in &mut scene.layers {
        layer.on = true;
        layer.joins = 0.0;
    }
    scene
}

fn render(scene: &Scene) -> Vec<f32> {
    render_scene(scene, &mut NoteCache::default()).samples
}

fn level(samples: &[f32]) -> f64 {
    let power: f64 = samples.iter().map(|s| f64::from(s * s)).sum();
    10.0 * (power / samples.len() as f64).max(1e-12).log10()
}

#[test]
fn the_same_request_writes_the_same_scene_and_another_seed_does_not() {
    for mood in MOODS {
        let scene = write_scene(request(mood, 5)).unwrap();
        assert_eq!(scene, write_scene(request(mood, 5)).unwrap());
        assert_ne!(scene, write_scene(request(mood, 6)).unwrap());
        // Whole rounds of the chords.
        let round = scene.chords.len() as u16 * u16::from(scene.chord_bars);
        assert_eq!(scene.bars % round, 0, "{mood:?}");
        let secs = f64::from(scene.bars) * scene.frames_per_bar() / 48_000.0;
        assert!((15.0..70.0).contains(&secs), "{mood:?} {secs}");
    }
}

#[test]
fn chords_move_in_small_steps_also_around_the_end() {
    for mood in MOODS {
        for seed in 0..20 {
            let scene = write_scene(request(mood, seed)).unwrap();
            let voiced = voicings(&scene);
            assert_eq!(voiced.len(), scene.chords.len());
            for (i, chord) in voiced.iter().enumerate() {
                let next = voiced[(i + 1) % voiced.len()];
                assert!(chord.is_sorted_by(|a, b| a < b), "{chord:?}");
                let moved: u32 = chord
                    .iter()
                    .zip(next)
                    .map(|(a, b)| u32::from(a.abs_diff(b)))
                    .sum();
                assert!(moved <= 14, "{mood:?} {seed}: {chord:?} to {next:?}");
            }
        }
    }
}

#[test]
fn every_layer_stays_in_the_key_and_inside_the_piece() {
    let major = [0, 2, 4, 5, 7, 9, 11];
    let mut scene = write_scene(request(Mood::Calm, 1)).unwrap();
    scene.key = 0;
    for layer in &scene.layers.clone() {
        let notes = events(&scene, layer);
        assert!(!notes.is_empty(), "{:?}", layer.role);
        for note in notes {
            assert!(note.step < u32::from(scene.bars) * 16);
            assert!(major.contains(&(note.pitch % 12)), "{note:?}");
            assert!(note.velocity > 0.0 && note.velocity <= 1.0);
        }
    }
}

#[test]
fn the_pad_blends_from_dark_to_bright() {
    let scene = write_scene(request(Mood::Calm, 1)).unwrap();
    let mut layer = scene.layers[1].clone();
    let mut at = |x, y| {
        layer.x = x;
        layer.y = y;
        blend(&layer)
    };
    assert!(at(1.0, 0.5).cutoff > at(0.5, 0.5).cutoff);
    assert!(at(0.5, 0.5).cutoff > at(0.0, 0.5).cutoff);
    assert!(at(0.5, 1.0).motion > at(0.5, 0.0).motion);
    // A corner is its own preset, but for what the pad's axes add.
    let presets = ad_dsp::synth_presets();
    let corner = &presets
        .iter()
        .find(|p| p.name == layer.corners[0])
        .unwrap()
        .patch;
    layer.x = 0.0;
    layer.y = 0.0;
    let got = blend(&layer);
    assert_eq!(got.wave, corner.wave);
    assert!((got.attack - corner.attack).abs() < 1e-6);
    assert_eq!(got.voices, corner.voices);
}

#[test]
fn rendering_is_repeatable_bounded_and_reuses_notes_safely() {
    let mut scene = small(Mood::Heroic);
    let mut cache = NoteCache::default();
    let first = render_scene(&scene, &mut cache);
    assert_eq!(first.samples, render(&scene));
    assert_eq!(first.channels, 2);
    let body = (f64::from(scene.bars) * scene.frames_per_bar()).round() as usize;
    assert_eq!(first.frames(), body);
    assert!(
        first
            .samples
            .iter()
            .all(|s| s.is_finite() && s.abs() <= 0.9)
    );
    assert!(level(&first.samples) > -35.0);
    // After a change, what was kept gives the same audio as starting over.
    scene.layers[1].x = 0.9;
    assert_eq!(render_scene(&scene, &mut cache).samples, render(&scene));
}

#[test]
fn a_looped_piece_has_no_seam_and_an_ending_one_dies_away() {
    let mut scene = small(Mood::Calm);
    let looped = render(&scene);
    let jump = |a: usize, b: usize| (looped[a] - looped[b]).abs();
    let inside = (2..looped.len())
        .map(|i| jump(i, i - 2))
        .fold(0.0, f32::max);
    let end = looped.len() - 2;
    assert!(jump(0, end) <= inside && jump(1, end + 1) <= inside);
    scene.looped = false;
    let ending = render(&scene);
    assert_eq!(ending.len(), looped.len() + 2 * 6 * 48_000);
    assert_eq!(ending[0], 0.0);
    assert!(ending[ending.len() - 1].abs() < 1e-4);
}

#[test]
fn a_higher_journey_is_louder_and_brighter() {
    let mut scene = small(Mood::Tense);
    scene.journey = vec![[0.0, 0.1], [1.0, 0.1]];
    let low = render(&scene);
    scene.journey = vec![[0.0, 0.9], [1.0, 0.9]];
    let high = render(&scene);
    let (l, h) = (level(&low), level(&high));
    assert!(h > l + 3.0, "{l} {h}");
    let edges = |s: &[f32]| level(&s.windows(3).map(|w| w[2] - w[0]).collect::<Vec<_>>());
    let (l, h) = (edges(&low) - l, edges(&high) - h);
    assert!(h > l + 2.0, "{l} {h}");
}

#[test]
fn layers_that_are_off_or_not_yet_in_are_silent() {
    let mut scene = small(Mood::Calm);
    for layer in &mut scene.layers {
        layer.on = false;
    }
    assert!(render(&scene).iter().all(|s| *s == 0.0));
    scene.layers[0].on = true;
    scene.layers[0].joins = 0.8;
    scene.journey = vec![[0.0, 0.2]];
    assert!(render(&scene).iter().all(|s| *s == 0.0));
}

#[test]
fn a_scene_becomes_editable_tracks_that_play() {
    let mut scene = small(Mood::Upbeat);
    scene.bars = 8;
    let song = add_scene(&Song::default(), &scene).unwrap();
    assert_eq!(song.tracks.len(), Role::ALL.len());
    assert_eq!(song.tempo, scene.tempo);
    let bar = scene.frames_per_bar();
    assert_eq!(song.loop_region, Some((0, (8.0 * bar).round() as u32)));
    for clip in song.tracks.iter().flat_map(|t| &t.clips) {
        let ClipSource::Pattern { id } = &clip.source else {
            panic!("expected a pattern")
        };
        assert!(song.patterns.iter().any(|p| p.id == *id));
    }
    assert!(level(&mix(&song, &Sounds::new()).samples) > -35.0);

    // Sending it again appends, without clashing.
    let twice = add_scene(&song, &scene).unwrap();
    assert_eq!(twice.tracks.len(), 2 * Role::ALL.len());
    assert_eq!(twice.loop_region.unwrap().0, (8.0 * bar).round() as u32);
}

#[test]
fn a_scene_that_cannot_be_played_is_refused() {
    let mut scene = small(Mood::Calm);
    scene.chords.clear();
    assert!(scene.validated().is_err());
    let mut scene = small(Mood::Calm);
    scene.layers.push(scene.layers[0].clone());
    assert!(scene.validated().is_err());
    let mut scene = small(Mood::Calm);
    scene.bars = u16::MAX;
    scene.tempo = f64::NAN;
    scene.journey = vec![[9.0, f64::NAN]];
    let fixed = scene.validated().unwrap();
    assert!(f64::from(fixed.bars) * fixed.frames_per_bar() <= f64::from(ad_core::MAX_SCENE_FRAMES));
}

#[test]
fn a_faster_arrangement_gets_the_notes_spread_out_to_match() {
    let mut scene = small(Mood::Calm);
    scene.tempo = 60.0;
    let alone = add_scene(&Song::default(), &scene).unwrap();
    let fast = Song {
        tempo: 120.0,
        ..Song::default()
    };
    // Something already there keeps its own tempo.
    let fast = add_scene(&add_loop(&fast, LOOP).unwrap(), &scene).unwrap();
    assert_eq!(fast.tempo, 120.0);
    let secs = |song: &Song| {
        let (a, b) = song.loop_region.unwrap();
        b - a
    };
    assert_eq!(secs(&fast), secs(&alone));
}

#[test]
fn the_longest_soundscapes_still_fit_in_the_arrangement() {
    for mood in MOODS {
        for seed in 0..5 {
            let mut scene = write_scene(SceneRequest {
                secs: 240.0,
                ..request(mood, seed)
            })
            .unwrap();
            for layer in &mut scene.layers {
                layer.on = true;
            }
            add_scene(&Song::default(), &scene).unwrap();
            let existing = add_loop(&Song::default(), LOOP).unwrap();
            add_scene(&existing, &scene)
                .unwrap_or_else(|e| panic!("{mood:?} {seed}: {}", e.message));
        }
    }
}
