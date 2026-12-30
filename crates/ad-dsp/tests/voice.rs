use ad_dsp::{SynthPatch, loop_effects, play_note, render_note, synth_presets};
use sha2::{Digest, Sha256};

/// Songs are rendered again every time they open, so a patch saved by an
/// earlier version must keep its sound to the last bit.
#[test]
fn the_first_presets_have_not_changed() {
    let mut hash = Sha256::new();
    for preset in synth_presets().iter().take(8) {
        for note in [36, 60, 84] {
            for sample in render_note(&preset.patch, note, 9000, 0.8) {
                hash.update(sample.to_bits().to_le_bytes());
            }
        }
    }
    let hash: String = hash.finalize().iter().map(|b| format!("{b:02x}")).collect();
    assert_eq!(
        hash,
        "98e664c06ab061f55d1f51dee567d770c3695882351fea1215912dd20fed00fa"
    );
}

/// How often the sound rises through zero in a stretch of it.
fn rises(samples: &[f32]) -> usize {
    samples
        .windows(2)
        .filter(|w| w[0] <= 0.0 && w[1] > 0.0)
        .count()
}

#[test]
fn a_patch_from_before_the_new_settings_still_loads() -> Result<(), serde_json::Error> {
    let old = r#"{"wave":"saw","detune":0,"sub":0.6,"attack":0.005,"decay":0.18,
        "sustain":0.55,"release":0.08,"cutoff":500,"resonance":1.2,"sweep":2,
        "drive":1,"gain":0.5}"#;
    let patch: SynthPatch = serde_json::from_str(old)?;
    assert_eq!(patch, synth_presets()[0].patch);
    Ok(())
}

#[test]
fn copies_spread_into_stereo_only_when_asked() {
    let mut patch = synth_presets()[0].patch.clone();
    patch.voices = 5;
    patch.detune = 15.0;
    assert_eq!(play_note(&patch, 60, None, 4800, 1.0).channels, 1);
    patch.width = 1.0;
    let wide = play_note(&patch, 60, None, 4800, 1.0);
    assert_eq!(wide.channels, 2);
    assert!(wide.samples.as_chunks::<2>().0.iter().any(|f| f[0] != f[1]));
}

#[test]
fn a_gliding_note_starts_at_the_one_before() {
    let mut patch = synth_presets()[1].patch.clone();
    patch.sub = 0.0;
    patch.drive = 0.0;
    patch.attack = 0.001;
    patch.glide = 0.5;
    let still = play_note(&patch, 72, None, 48_000, 1.0).samples;
    let slid = play_note(&patch, 72, Some(60), 48_000, 1.0).samples;
    // The first tenth of a second is near the lower octave, the end is not.
    assert!(rises(&slid[..4800]) < rises(&still[..4800]) * 8 / 10);
    assert!(rises(&slid[43_200..48_000]).abs_diff(rises(&still[43_200..48_000])) <= 1);
}

#[test]
fn a_loop_with_effects_has_no_seam() {
    let mut patch = synth_presets()[0].patch.clone();
    patch.echo = 0.6;
    patch.reverb = 0.6;
    // A click near the end of a one second loop.
    let mut audio = vec![[0.0_f32; 2]; 48_000];
    audio[47_000] = [0.8; 2];
    loop_effects(&patch, &mut audio, 24_000.0);
    assert!(
        audio
            .iter()
            .flatten()
            .all(|s| s.is_finite() && s.abs() < 1.0)
    );
    // What rings on is heard at the start of the pass.
    assert!(audio[..20_000].iter().any(|f| f[0].abs() > 0.01));
    let jump = (audio[0][0] - audio[47_999][0]).abs();
    assert!(jump < 0.05, "{jump}");
}
