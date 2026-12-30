//! Instruments for patterns: a small synthesiser and a synthesised drum kit.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::dsp::{self, Response, Svf};
use crate::recipe::{Drive, DriveKind, Filter, FilterKind, Layer, Master, Recipe, Source};
use crate::{ENGINE_VERSION, Macros, SAMPLE_RATE, render};

/// A playable synth sound. Times are in seconds.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SynthPatch {
    /// Sine, triangle, square or saw.
    pub wave: Source,
    /// A second oscillator this many cents away; 0 is off.
    pub detune: f64,
    /// Level of a sine one octave down.
    pub sub: f64,
    pub attack: f64,
    pub decay: f64,
    /// 0 to 1.
    pub sustain: f64,
    pub release: f64,
    /// Low-pass cutoff in Hz.
    pub cutoff: f64,
    pub resonance: f64,
    /// Octaves the filter starts above the cutoff, falling over the decay.
    pub sweep: f64,
    /// 0 is clean.
    pub drive: f64,
    pub gain: f64,
}

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct SynthPreset {
    pub name: String,
    pub patch: SynthPatch,
}

impl SynthPatch {
    pub fn clamped(mut self) -> Self {
        let fix = |v: &mut f64, lo: f64, hi: f64| {
            *v = if v.is_finite() { v.clamp(lo, hi) } else { lo };
        };
        fix(&mut self.detune, 0.0, 100.0);
        fix(&mut self.sub, 0.0, 1.0);
        fix(&mut self.attack, 0.001, 4.0);
        fix(&mut self.decay, 0.001, 4.0);
        fix(&mut self.sustain, 0.0, 1.0);
        fix(&mut self.release, 0.005, 4.0);
        fix(&mut self.cutoff, 40.0, 18_000.0);
        fix(&mut self.resonance, 0.1, 15.0);
        fix(&mut self.sweep, 0.0, 6.0);
        fix(&mut self.drive, 0.0, 10.0);
        fix(&mut self.gain, 0.0, 1.0);
        if matches!(self.wave, Source::White | Source::Pink | Source::Brown) {
            self.wave = Source::Saw;
        }
        self
    }
}

/// Built-in synth sounds, grouped by the part they suit.
pub fn synth_presets() -> Vec<SynthPreset> {
    use Source::{Saw, Sine, Square, Triangle};
    // name, wave, detune, sub, a, d, s, r, cutoff, q, sweep, drive, gain
    #[rustfmt::skip]
    let table = [
        ("Bass", Saw, 0.0, 0.6, 0.005, 0.18, 0.55, 0.08, 500.0, 1.2, 2.0, 1.0, 0.5),
        ("Deep bass", Sine, 0.0, 0.7, 0.01, 0.3, 0.8, 0.12, 900.0, 0.7, 0.0, 0.5, 0.55),
        ("Lead", Square, 8.0, 0.0, 0.01, 0.2, 0.6, 0.15, 3200.0, 1.0, 1.0, 0.0, 0.28),
        ("Soft lead", Triangle, 6.0, 0.0, 0.03, 0.3, 0.7, 0.25, 4000.0, 0.7, 0.0, 0.0, 0.4),
        ("Pad", Saw, 14.0, 0.0, 0.35, 0.6, 0.7, 0.8, 1600.0, 0.7, 0.5, 0.0, 0.18),
        ("Glass pad", Triangle, 10.0, 0.0, 0.5, 0.8, 0.8, 1.2, 6000.0, 0.7, 0.0, 0.0, 0.25),
        ("Pluck", Saw, 5.0, 0.0, 0.002, 0.16, 0.0, 0.12, 900.0, 2.0, 3.0, 0.0, 0.4),
        ("Chiptune", Square, 0.0, 0.0, 0.001, 0.05, 0.8, 0.02, 16000.0, 0.7, 0.0, 0.0, 0.22),
    ];
    table
        .into_iter()
        .map(
            |(
                name,
                wave,
                detune,
                sub,
                attack,
                decay,
                sustain,
                release,
                cutoff,
                resonance,
                sweep,
                drive,
                gain,
            )| {
                SynthPreset {
                    name: name.into(),
                    patch: SynthPatch {
                        wave,
                        detune,
                        sub,
                        attack,
                        decay,
                        sustain,
                        release,
                        cutoff,
                        resonance,
                        sweep,
                        drive,
                        gain,
                    },
                }
            },
        )
        .collect()
}

fn oscillator(wave: Source, phase: f64, step: f64) -> f64 {
    match wave {
        Source::Sine => dsp::sine(phase),
        Source::Triangle => dsp::triangle(phase, step),
        Source::Square => dsp::square(phase, step),
        _ => dsp::saw(phase, step),
    }
}

/// One note held for `gate` frames, followed by its release. `note` is a MIDI
/// number (69 is A4).
pub fn render_note(patch: &SynthPatch, note: u8, gate: usize, velocity: f64) -> Vec<f32> {
    let patch = patch.clone().clamped();
    let rate = f64::from(SAMPLE_RATE);
    let release = (patch.release * rate) as usize;
    let freq = 440.0 * libm::pow(2.0, (f64::from(note) - 69.0) / 12.0);
    let step = (freq / rate).min(0.45);
    let spread = libm::pow(2.0, patch.detune / 1200.0);
    let (mut a, mut b, mut c) = (0.0_f64, 0.25_f64, 0.0_f64);
    let mut filter = Svf::default();
    // Envelope level while held, at a given time.
    let held = |t: f64| {
        if t < patch.attack {
            t / patch.attack
        } else {
            // Exponential approach to the sustain level.
            patch.sustain
                + (1.0 - patch.sustain) * libm::exp(-4.0 * (t - patch.attack) / patch.decay)
        }
    };
    let released_from = held(gate as f64 / rate);
    (0..gate + release)
        .map(|i| {
            let t = i as f64 / rate;
            let mut x = oscillator(patch.wave, a, step);
            if patch.detune > 0.0 {
                x = 0.6 * (x + oscillator(patch.wave, b, (step * spread).min(0.45)));
            }
            x += patch.sub * dsp::sine(c);
            a = (a + step) % 1.0;
            b = (b + step * spread) % 1.0;
            c = (c + step * 0.5) % 1.0;
            let cutoff =
                patch.cutoff * libm::pow(2.0, patch.sweep * libm::exp(-4.0 * t / patch.decay));
            x = filter.process(x, cutoff, patch.resonance, rate, Response::Low);
            let level = if i < gate {
                held(t)
            } else {
                let left = 1.0 - (i - gate) as f64 / release.max(1) as f64;
                released_from * left * left
            };
            x *= level;
            if patch.drive > 0.0 {
                x = libm::tanh(x * (1.0 + patch.drive)) / libm::tanh(1.0 + patch.drive);
            }
            (x * patch.gain * velocity.clamp(0.0, 1.0)) as f32
        })
        .collect()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum DrumVoice {
    Kick,
    Snare,
    ClosedHat,
    OpenHat,
    LowTom,
    HighTom,
    Clap,
    Cymbal,
}

impl DrumVoice {
    pub const ALL: [Self; 8] = [
        Self::Kick,
        Self::Snare,
        Self::ClosedHat,
        Self::OpenHat,
        Self::LowTom,
        Self::HighTom,
        Self::Clap,
        Self::Cymbal,
    ];
}

fn layer(source: Source, gain: f64, freq: f64, env: [f64; 4]) -> Layer {
    Layer {
        source,
        gain,
        pan: 0.0,
        freq,
        delay: 0.0,
        length: 1.0,
        env,
        pitch: Vec::new(),
        lfo: None,
        filter: None,
        drive: None,
        repeat: 0.0,
    }
}

fn filtered(mut l: Layer, kind: FilterKind, cutoff: f64, q: f64) -> Layer {
    l.filter = Some(Filter {
        kind,
        cutoff,
        q,
        sweep: Vec::new(),
    });
    l
}

fn drum_recipe(voice: DrumVoice) -> (Vec<Layer>, f64) {
    use FilterKind::{Band, High, Low};
    use Source::{Sine, Square, Triangle, White};
    // A fast percussive envelope: nearly all release.
    let hit = [0.002, 0.0, 1.0, 0.95];
    let tom = |freq| {
        let mut body = layer(Sine, 0.8, freq, hit);
        body.pitch = vec![[0.0, 7.0], [0.3, 0.0], [1.0, -2.0]];
        vec![
            body,
            filtered(
                layer(White, 0.08, 0.0, [0.0, 0.0, 1.0, 1.0]),
                Low,
                2000.0,
                0.7,
            ),
        ]
    };
    match voice {
        DrumVoice::Kick => {
            let mut body = layer(Sine, 0.95, 52.0, hit);
            body.pitch = vec![[0.0, 30.0], [0.08, 6.0], [0.3, 0.0], [1.0, -2.0]];
            body.drive = Some(Drive {
                kind: DriveKind::Soft,
                amount: 1.0,
            });
            let mut click = filtered(layer(White, 0.2, 0.0, hit), Low, 4000.0, 0.7);
            click.length = 0.04;
            (vec![body, click], 0.45)
        }
        DrumVoice::Snare => {
            let mut tone = layer(Triangle, 0.5, 185.0, hit);
            tone.pitch = vec![[0.0, 5.0], [0.2, 0.0]];
            tone.length = 0.6;
            let noise = filtered(layer(White, 0.55, 0.0, hit), High, 1500.0, 0.7);
            (vec![tone, noise], 0.28)
        }
        DrumVoice::ClosedHat => (
            vec![filtered(layer(White, 0.4, 0.0, hit), High, 7500.0, 0.9)],
            0.07,
        ),
        DrumVoice::OpenHat => (
            vec![filtered(layer(White, 0.35, 0.0, hit), High, 7000.0, 0.9)],
            0.4,
        ),
        DrumVoice::LowTom => (tom(95.0), 0.4),
        DrumVoice::HighTom => (tom(165.0), 0.3),
        DrumVoice::Clap => {
            let mut burst = filtered(
                layer(White, 0.9, 0.0, [0.0, 0.0, 1.0, 0.3]),
                Band,
                1200.0,
                1.4,
            );
            burst.repeat = 90.0;
            burst.length = 0.2;
            let mut tail = filtered(layer(White, 0.6, 0.0, hit), Band, 1300.0, 1.0);
            tail.delay = 0.15;
            tail.length = 0.85;
            (vec![burst, tail], 0.25)
        }
        DrumVoice::Cymbal => {
            let hiss = filtered(layer(White, 0.3, 0.0, hit), High, 5000.0, 0.7);
            let ring = filtered(layer(Square, 0.08, 540.0, hit), High, 4000.0, 0.7);
            let other = filtered(layer(Square, 0.08, 800.0, hit), High, 4000.0, 0.7);
            (vec![hiss, ring, other], 1.4)
        }
    }
}

/// A drum hit at full velocity, mono.
pub fn render_drum(voice: DrumVoice) -> Vec<f32> {
    let (layers, secs) = drum_recipe(voice);
    render(&Recipe {
        engine_version: ENGINE_VERSION,
        preset_id: String::new(),
        preset_version: 0,
        seed: 0x00D1_2053,
        variation: voice as u32,
        frames: (secs * f64::from(SAMPLE_RATE)) as u32,
        sample_rate: SAMPLE_RATE,
        macros: Macros {
            pitch: 0.0,
            intensity: 0.0,
            texture: 0.0,
            randomness: 0.0,
        },
        layers,
        master: Master::default(),
    })
    .samples
}
