//! Instruments for patterns: a small synthesiser and a synthesised drum kit.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::dsp::{self, Response, Svf, derive_seed};
use crate::fx::{Chorus, Echo, Room};
use crate::recipe::{Drive, DriveKind, Filter, FilterKind, Layer, Master, Recipe, Source};
use crate::tone::{Unison, wave};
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
    /// The wave that `morph` moves towards.
    #[serde(default = "sine")]
    pub into: Source,
    #[serde(default)]
    pub morph: f64,
    /// Detuned copies. With 1, `detune` is the older two-oscillator sound.
    #[serde(default = "one")]
    pub voices: u8,
    /// How far the copies spread across the stereo field, 0 to 1.
    #[serde(default)]
    pub width: f64,
    /// Cents each copy wanders by itself.
    #[serde(default)]
    pub drift: f64,
    /// Slow movement of the filter and the morph, 0 to 1.
    #[serde(default)]
    pub motion: f64,
    /// Seconds to slide from the note before.
    #[serde(default)]
    pub glide: f64,
    #[serde(default)]
    pub chorus: f64,
    #[serde(default)]
    pub echo: f64,
    #[serde(default)]
    pub reverb: f64,
}

fn sine() -> Source {
    Source::Sine
}

fn one() -> u8 {
    1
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
        fix(&mut self.morph, 0.0, 1.0);
        self.voices = self.voices.clamp(1, 7);
        fix(&mut self.width, 0.0, 1.0);
        fix(&mut self.drift, 0.0, 50.0);
        fix(&mut self.motion, 0.0, 1.0);
        fix(&mut self.glide, 0.0, 2.0);
        fix(&mut self.chorus, 0.0, 1.0);
        fix(&mut self.echo, 0.0, 1.0);
        fix(&mut self.reverb, 0.0, 1.0);
        if matches!(self.into, Source::White | Source::Pink | Source::Brown) {
            self.into = Source::Sine;
        }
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
    let plain = [
        ("Bass", Saw, 0.0, 0.6, 0.005, 0.18, 0.55, 0.08, 500.0, 1.2, 2.0, 1.0, 0.5),
        ("Deep bass", Sine, 0.0, 0.7, 0.01, 0.3, 0.8, 0.12, 900.0, 0.7, 0.0, 0.5, 0.55),
        ("Lead", Square, 8.0, 0.0, 0.01, 0.2, 0.6, 0.15, 3200.0, 1.0, 1.0, 0.0, 0.28),
        ("Soft lead", Triangle, 6.0, 0.0, 0.03, 0.3, 0.7, 0.25, 4000.0, 0.7, 0.0, 0.0, 0.4),
        ("Pad", Saw, 14.0, 0.0, 0.35, 0.6, 0.7, 0.8, 1600.0, 0.7, 0.5, 0.0, 0.18),
        ("Glass pad", Triangle, 10.0, 0.0, 0.5, 0.8, 0.8, 1.2, 6000.0, 0.7, 0.0, 0.0, 0.25),
        ("Pluck", Saw, 5.0, 0.0, 0.002, 0.16, 0.0, 0.12, 900.0, 2.0, 3.0, 0.0, 0.4),
        ("Chiptune", Square, 0.0, 0.0, 0.001, 0.05, 0.8, 0.02, 16000.0, 0.7, 0.0, 0.0, 0.22),
        ("Velvet pad", Saw, 13.0, 0.25, 0.9, 1.2, 0.85, 1.8, 1100.0, 0.7, 0.6, 0.0, 0.3),
        ("Wide saws", Saw, 18.0, 0.2, 0.02, 0.5, 0.8, 0.35, 5200.0, 0.8, 0.8, 0.0, 0.32),
        ("Night drive", Square, 9.0, 0.4, 0.01, 0.35, 0.6, 0.3, 1300.0, 1.4, 1.6, 0.3, 0.32),
        ("Slow glass", Sine, 7.0, 0.0, 0.4, 1.0, 0.8, 2.2, 7000.0, 0.7, 0.0, 0.0, 0.32),
        ("Glide lead", Saw, 7.0, 0.15, 0.02, 0.4, 0.75, 0.3, 2600.0, 1.1, 0.8, 0.0, 0.32),
        ("Echo keys", Triangle, 6.0, 0.0, 0.003, 0.5, 0.15, 0.6, 3600.0, 0.8, 1.2, 0.0, 0.42),
    ];
    // name, into, morph, voices, width, drift, motion, glide, chorus, echo, reverb
    #[rustfmt::skip]
    let rich = [
        ("Velvet pad", Triangle, 0.35, 5, 0.9, 6.0, 0.5, 0.0, 0.35, 0.0, 0.45),
        ("Wide saws", Sine, 0.0, 7, 1.0, 4.0, 0.15, 0.0, 0.0, 0.1, 0.2),
        ("Night drive", Saw, 0.5, 3, 0.6, 5.0, 0.3, 0.0, 0.4, 0.2, 0.15),
        ("Slow glass", Triangle, 0.4, 5, 1.0, 7.0, 0.7, 0.0, 0.5, 0.25, 0.6),
        ("Glide lead", Square, 0.3, 3, 0.5, 5.0, 0.2, 0.12, 0.2, 0.25, 0.25),
        ("Echo keys", Sine, 0.3, 3, 0.7, 3.0, 0.1, 0.0, 0.3, 0.45, 0.3),
    ];
    plain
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
                let extra = rich.iter().find(|r| r.0 == name);
                let &(_, into, morph, voices, width, drift, motion, glide, chorus, echo, reverb) =
                    extra.unwrap_or(&("", Sine, 0.0, 1, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0));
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
                        into,
                        morph,
                        voices,
                        width,
                        drift,
                        motion,
                        glide,
                        chorus,
                        echo,
                        reverb,
                    },
                }
            },
        )
        .collect()
}

/// A rendered note, interleaved.
#[derive(Debug, Clone, PartialEq)]
pub struct Voiced {
    pub samples: Vec<f32>,
    pub channels: u16,
}

/// One note held for `gate` frames, followed by its release. `note` is a MIDI
/// number (69 is A4).
pub fn render_note(patch: &SynthPatch, note: u8, gate: usize, velocity: f64) -> Vec<f32> {
    play_note(patch, note, None, gate, velocity).samples
}

/// Like [`render_note`], sliding from the note `before` if the patch glides.
/// In stereo when the patch spreads its copies.
pub fn play_note(
    patch: &SynthPatch,
    note: u8,
    before: Option<u8>,
    gate: usize,
    velocity: f64,
) -> Voiced {
    let patch = patch.clone().clamped();
    let rate = f64::from(SAMPLE_RATE);
    let release = (patch.release * rate) as usize;
    let freq = 440.0 * libm::pow(2.0, (f64::from(note) - 69.0) / 12.0);
    let step = (freq / rate).min(0.45);
    let spread = libm::pow(2.0, patch.detune / 1200.0);
    let stereo = patch.voices > 1 && patch.width > 0.0;
    let mut copies = (patch.voices > 1 || patch.drift > 0.0).then(|| {
        Unison::new(
            derive_seed(&[u64::from(note), 5]),
            patch.voices,
            patch.detune,
            patch.width,
            patch.drift,
            rate,
        )
    });
    let slide = before
        .filter(|_| patch.glide > 0.0)
        .map_or(0.0, |b| f64::from(b) - f64::from(note));
    // Each pitch starts its slow movement at its own point.
    let turn = f64::from(note) * 0.381_966;
    let (mut a, mut b, mut c) = (0.0_f64, 0.25_f64, 0.0_f64);
    let mut filters = [Svf::default(), Svf::default()];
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
    let channels = 1 + usize::from(stereo);
    let mut samples = Vec::with_capacity((gate + release) * channels);
    for i in 0..gate + release {
        let t = i as f64 / rate;
        let step = if slide == 0.0 {
            step
        } else {
            let left = slide * libm::exp(-5.0 * t / patch.glide);
            (step * libm::pow(2.0, left / 12.0)).min(0.45)
        };
        let sway = if patch.motion > 0.0 {
            patch.motion * dsp::sine((t * 0.14 + turn) % 1.0)
        } else {
            0.0
        };
        let morph = if patch.morph > 0.0 {
            (patch.morph + sway * 0.4).clamp(0.0, 1.0)
        } else {
            0.0
        };
        let tone = |phase: f64, step: f64| {
            let x = wave(patch.wave, phase, step);
            if morph > 0.0 {
                x + (wave(patch.into, phase, step) - x) * morph
            } else {
                x
            }
        };
        let mut sides = if let Some(copies) = &mut copies {
            copies.next(step, tone)
        } else {
            let mut x = tone(a, step);
            if patch.detune > 0.0 {
                x = 0.6 * (x + tone(b, (step * spread).min(0.45)));
            }
            [x, x]
        };
        let sub = patch.sub * dsp::sine(c);
        a = (a + step) % 1.0;
        b = (b + step * spread) % 1.0;
        c = (c + step * 0.5) % 1.0;
        let mut octaves = patch.sweep * libm::exp(-4.0 * t / patch.decay);
        if sway != 0.0 {
            octaves += sway;
        }
        let cutoff = patch.cutoff * libm::pow(2.0, octaves);
        let level = if i < gate {
            held(t)
        } else {
            let left = 1.0 - (i - gate) as f64 / release.max(1) as f64;
            released_from * left * left
        };
        for (x, filter) in sides.iter_mut().zip(&mut filters).take(channels) {
            let mut y = filter.process(*x + sub, cutoff, patch.resonance, rate, Response::Low);
            y *= level;
            if patch.drive > 0.0 {
                y = libm::tanh(y * (1.0 + patch.drive)) / libm::tanh(1.0 + patch.drive);
            }
            samples.push((y * patch.gain * velocity.clamp(0.0, 1.0)) as f32);
        }
    }
    Voiced {
        samples,
        channels: channels as u16,
    }
}

impl SynthPatch {
    pub fn has_effects(&self) -> bool {
        self.chorus > 0.0 || self.echo > 0.0 || self.reverb > 0.0
    }
}

/// Chorus, echo and reverb over one pass of a loop, in stereo. The loop is run
/// through them beforehand, so what rings past the end is heard at the start.
/// `beat` is a quarter note in frames; echoes fall on dotted eighths.
pub fn loop_effects(patch: &SynthPatch, audio: &mut [[f32; 2]], beat: f64) {
    part_effects(patch, audio, beat, true);
}

/// Like [`loop_effects`]; `looped` off starts from silence.
pub fn part_effects(patch: &SynthPatch, audio: &mut [[f32; 2]], beat: f64, looped: bool) {
    let patch = patch.clone().clamped();
    let rate = f64::from(SAMPLE_RATE);
    let mut chorus = Chorus::new(rate);
    // Two seconds are enough for the slowest tempo.
    let mut echo = Echo::new((beat * 0.75 / rate).clamp(0.01, 2.0), rate);
    let mut room = Room::new(rate);
    let warm = (4.0 * rate) as usize;
    let passes = if looped {
        1 + warm.div_ceil(audio.len().max(1))
    } else {
        1
    };
    for pass in 0..passes {
        let last = pass + 1 == passes;
        // Long loops only need their end to warm up.
        let from = if last {
            0
        } else {
            audio.len().saturating_sub(warm)
        };
        for frame in &mut audio[from..] {
            let mut x = frame.map(f64::from);
            if patch.chorus > 0.0 {
                x = chorus.process(x, 0.55, 0.6, patch.chorus);
            }
            if patch.echo > 0.0 {
                x = echo.process(x, 0.25 + 0.4 * patch.echo, 3500.0, patch.echo * 0.8);
            }
            if patch.reverb > 0.0 {
                x = room.process(x, 0.8, 0.45, patch.reverb * 0.8);
            }
            if last {
                *frame = x.map(|v| v as f32);
            }
        }
    }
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
