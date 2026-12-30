use std::collections::BTreeMap;

use ad_dsp::{Layer, Macros, Master, Preset, Recipe, SAMPLE_RATE, Source, presets, render};
use sha2::{Digest, Sha256};

type Result = std::result::Result<(), Box<dyn std::error::Error>>;

const SEED: u64 = 48_213_907;

fn hash(samples: &[f32]) -> String {
    let mut h = Sha256::new();
    for s in samples {
        h.update(s.to_bits().to_le_bytes());
    }
    h.finalize()
        .iter()
        .take(16)
        .map(|b| format!("{b:02x}"))
        .collect()
}

fn rms(x: &[f32]) -> f32 {
    (x.iter().map(|s| s * s).sum::<f32>() / x.len().max(1) as f32).sqrt()
}

fn default_recipe(p: &Preset, variation: u32) -> Recipe {
    p.recipe(SEED, variation, p.duration_secs(), p.default_macros())
        .expect("valid preset")
}

#[test]
fn there_are_four_presets_in_each_of_six_categories() -> Result {
    let all = presets()?;
    let mut per_category = BTreeMap::new();
    let mut ids = std::collections::BTreeSet::new();
    for p in &all {
        *per_category
            .entry(format!("{:?}", p.category()))
            .or_insert(0) += 1;
        assert!(ids.insert(p.id().to_owned()), "duplicate id {}", p.id());
    }
    assert_eq!(per_category.len(), 6);
    assert!(per_category.values().all(|&n| n >= 4), "{per_category:?}");
    Ok(())
}

/// Extreme settings must stay finite, bounded, audible and free of edge clicks.
#[test]
fn every_preset_renders_safely_across_the_control_range() -> Result {
    for p in presets()? {
        for level in [0.0, 50.0, 100.0] {
            for pitch in [-24.0, 0.0, 24.0] {
                let macros = Macros {
                    pitch,
                    intensity: level,
                    texture: level,
                    randomness: level,
                };
                let recipe = p.recipe(SEED, 1, p.duration_secs().min(1.0), macros)?;
                let out = render(&recipe);
                let at = format!("{} level={level} pitch={pitch}", p.id());
                assert_eq!(out.samples.len(), recipe.frames as usize, "{at}");
                assert!(
                    out.samples
                        .iter()
                        .all(|s| s.is_finite() && s.abs() <= 0.967),
                    "{at}"
                );
                assert!(
                    rms(&out.samples) > 0.003,
                    "{at} is near silent: {}",
                    rms(&out.samples)
                );
                assert!(out.samples[0].abs() < 0.02, "{at} starts with a click");
                assert!(
                    out.samples.last().is_some_and(|s| s.abs() < 0.02),
                    "{at} ends with a click"
                );
            }
        }
    }
    Ok(())
}

#[test]
fn seeds_and_variations_reproduce_and_differ() -> Result {
    for p in presets()? {
        let a = render(&default_recipe(&p, 0));
        assert_eq!(a, render(&default_recipe(&p, 0)), "{}", p.id());
        assert_ne!(
            hash(&a.samples),
            hash(&render(&default_recipe(&p, 1)).samples),
            "{}",
            p.id()
        );
        let other = p.recipe(SEED + 1, 0, p.duration_secs(), p.default_macros())?;
        assert_ne!(
            hash(&a.samples),
            hash(&render(&other).samples),
            "{}",
            p.id()
        );
    }
    Ok(())
}

#[test]
fn a_saved_recipe_renders_the_same_without_its_preset() -> Result {
    let p = &presets()?[0];
    let recipe = default_recipe(p, 3);
    let stored = serde_json::to_string(&recipe)?;
    let loaded: Recipe = serde_json::from_str(&stored)?;
    assert_eq!(loaded, recipe);
    assert_eq!(render(&loaded), render(&recipe));
    Ok(())
}

/// Guards reproducibility: a failure means output changed, so either fix the
/// regression or raise ENGINE_VERSION (or the preset version) and regenerate.
#[test]
fn output_matches_the_golden_hashes() -> Result {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/golden.txt");
    let actual: String = presets()?
        .iter()
        .map(|p| {
            let out = render(&default_recipe(p, 0));
            format!(
                "v{} {} {}\n",
                ad_dsp::ENGINE_VERSION,
                p.id(),
                hash(&out.samples)
            )
        })
        .collect();
    if std::env::var_os("UPDATE_GOLDEN").is_some() {
        std::fs::write(path, &actual)?;
    }
    assert_eq!(std::fs::read_to_string(path)?, actual);
    Ok(())
}

fn tone(source: Source, freq: f64) -> Layer {
    Layer {
        source,
        gain: 0.5,
        pan: 0.0,
        freq,
        delay: 0.0,
        length: 1.0,
        env: [0.0, 0.0, 1.0, 0.0],
        pitch: vec![],
        lfo: None,
        filter: None,
        drive: None,
        repeat: 0.0,
    }
}

fn recipe(layers: Vec<Layer>) -> Recipe {
    Recipe {
        engine_version: ad_dsp::ENGINE_VERSION,
        preset_id: "test".into(),
        preset_version: 1,
        seed: 1,
        variation: 0,
        frames: SAMPLE_RATE,
        sample_rate: SAMPLE_RATE,
        macros: Macros {
            pitch: 0.0,
            intensity: 0.0,
            texture: 0.0,
            randomness: 0.0,
        },
        layers,
        master: Master::default(),
    }
}

fn rising_crossings(x: &[f32]) -> usize {
    x.windows(2).filter(|w| w[0] <= 0.0 && w[1] > 0.0).count()
}

#[test]
fn oscillators_play_at_the_requested_frequency() {
    for source in [Source::Sine, Source::Triangle, Source::Square, Source::Saw] {
        let out = render(&recipe(vec![tone(source, 441.0)]));
        let n = rising_crossings(&out.samples);
        assert!((439..=443).contains(&n), "{source:?}: {n}");
        assert!(out.samples.iter().all(|s| s.abs() < 0.7), "{source:?}");
    }
}

#[test]
fn an_octave_of_pitch_envelope_doubles_the_frequency() {
    let mut layer = tone(Source::Sine, 300.0);
    layer.pitch = vec![[0.0, 12.0], [1.0, 12.0]];
    let n = rising_crossings(&render(&recipe(vec![layer])).samples);
    assert!((598..=602).contains(&n), "{n}");
}

#[test]
fn filters_cut_what_they_should() {
    let level = |kind, freq| {
        let mut layer = tone(Source::Sine, freq);
        layer.filter = Some(ad_dsp::Filter {
            kind,
            cutoff: 1000.0,
            q: 0.707,
            sweep: vec![],
        });
        rms(&render(&recipe(vec![layer])).samples)
    };
    use ad_dsp::FilterKind::{Band, High, Low};
    assert!(level(Low, 100.0) > 0.33 && level(Low, 10_000.0) < 0.01);
    assert!(level(High, 10_000.0) > 0.33 && level(High, 100.0) < 0.01);
    assert!(level(Band, 1000.0) > 0.33 && level(Band, 50.0) < 0.05 && level(Band, 15_000.0) < 0.05);
}

#[test]
fn the_peak_guard_reports_what_it_removed() {
    let out = render(&recipe(vec![
        tone(Source::Sine, 200.0),
        tone(Source::Sine, 200.0),
        tone(Source::Sine, 200.0),
    ]));
    assert!(
        out.peak <= 0.967 && out.limited_db > 3.0,
        "{} {}",
        out.peak,
        out.limited_db
    );
}

#[test]
fn panning_makes_stereo_and_keeps_the_centre_level() {
    let mono = render(&recipe(vec![tone(Source::Sine, 440.0)]));
    let mut layer = tone(Source::Sine, 440.0);
    layer.pan = -1.0;
    let left = render(&recipe(vec![layer]));
    assert_eq!((mono.channels, left.channels), (1, 2));
    assert_eq!(left.samples.len(), mono.samples.len() * 2);
    for (frame, m) in left.samples.chunks(2).zip(&mono.samples) {
        assert_eq!((frame[0], frame[1]), (*m, 0.0));
    }
}

#[test]
fn edited_layers_replace_the_presets_and_are_clamped() -> Result {
    let presets = ad_dsp::presets()?;
    let preset = &presets[0];
    let macros = preset.default_macros();
    let mut layers = preset.layers(macros)?;
    layers.truncate(1);
    layers[0].gain = 1e9;
    let recipe = preset.custom_recipe(7, 0, 0.2, macros, &layers)?;
    assert_eq!(recipe.layers.len(), 1);
    assert!(recipe.layers[0].gain <= 4.8);
    assert_eq!(
        render(&recipe),
        render(&preset.custom_recipe(7, 0, 0.2, macros, &layers)?)
    );
    assert_ne!(
        render(&recipe),
        render(&preset.custom_recipe(7, 1, 0.2, macros, &layers)?)
    );
    assert!(preset.custom_recipe(7, 0, 0.2, macros, &[]).is_err());
    Ok(())
}
