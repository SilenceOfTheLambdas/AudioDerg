//! Oscillators with several detuned voices, and drawn waves.

use crate::dsp::{self, Random, derive_seed};
use crate::recipe::Source;

/// Points in one cycle of a drawn wave.
pub const DRAWN_POINTS: usize = 64;
const CYCLE: usize = 512;
/// How often the slow movement of a voice is worked out.
const DRIFT_FRAMES: u32 = 32;

pub fn wave(source: Source, phase: f64, step: f64) -> f64 {
    match source {
        Source::Sine => dsp::sine(phase),
        Source::Triangle => dsp::triangle(phase, step),
        Source::Square => dsp::square(phase, step),
        _ => dsp::saw(phase, step),
    }
}

/// A wave drawn by hand, kept as versions with fewer and fewer harmonics so
/// that high notes do not alias.
pub struct Drawn {
    /// 32, 16, 8, 4, 2 and 1 harmonics.
    cycles: Vec<Vec<f64>>,
}

impl Drawn {
    pub fn new(points: &[f64]) -> Self {
        let n = points.len().max(1) as f64;
        let harmonics: Vec<(f64, f64)> = (1..=DRAWN_POINTS / 2)
            .map(|h| {
                points
                    .iter()
                    .enumerate()
                    .fold((0.0, 0.0), |(re, im), (i, v)| {
                        let at = h as f64 * i as f64 / n;
                        (
                            re + v * dsp::sine((at + 0.25) % 1.0),
                            im + v * dsp::sine(at % 1.0),
                        )
                    })
            })
            .collect();
        let cycles = (0..6)
            .map(|level| {
                let kept = (DRAWN_POINTS / 2) >> level;
                (0..CYCLE)
                    .map(|i| {
                        harmonics
                            .iter()
                            .take(kept)
                            .enumerate()
                            .map(|(h, (re, im))| {
                                let at = (h + 1) as f64 * i as f64 / CYCLE as f64;
                                (re * dsp::sine((at + 0.25) % 1.0) + im * dsp::sine(at % 1.0)) * 2.0
                                    / n
                            })
                            .sum()
                    })
                    .collect()
            })
            .collect();
        Self { cycles }
    }

    pub fn at(&self, phase: f64, step: f64) -> f64 {
        let level = (0..5)
            .find(|l| step * f64::from(32_u32 >> l) < 0.45)
            .unwrap_or(5);
        let place = phase * CYCLE as f64;
        let index = place as usize % CYCLE;
        let cycle = &self.cycles[level];
        let next = cycle[(index + 1) % CYCLE];
        cycle[index] + (next - cycle[index]) * (place - libm::floor(place))
    }
}

struct Voice {
    phase: f64,
    cents: f64,
    ratio: f64,
    sides: [f64; 2],
    random: Random,
    from: f64,
    to: f64,
}

/// One to seven copies of an oscillator, spread in pitch and across the
/// stereo field, each wandering slowly on its own.
pub struct Unison {
    voices: Vec<Voice>,
    drift: f64,
    clock: u32,
    /// Frames between two random turns of the drift.
    turn: u32,
}

impl Unison {
    pub fn new(seed: u64, count: u8, detune: f64, width: f64, drift: f64, rate: f64) -> Self {
        let count = count.clamp(1, 7);
        let level = 1.0 / libm::sqrt(f64::from(count));
        let voices = (0..count)
            .map(|i| {
                let mut random = Random::new(derive_seed(&[seed, u64::from(i), 3]));
                let place = if count == 1 {
                    0.0
                } else {
                    2.0 * f64::from(i) / f64::from(count - 1) - 1.0
                };
                // Neighbours in pitch sit on opposite sides.
                let pan = if i % 2 == 0 { place } else { -place } * width;
                Voice {
                    phase: if count == 1 {
                        0.0
                    } else {
                        0.5 + 0.5 * random.bipolar()
                    } % 1.0,
                    cents: place * detune,
                    ratio: 1.0,
                    sides: [(1.0 - pan).min(1.0) * level, (1.0 + pan).min(1.0) * level],
                    from: random.bipolar(),
                    to: random.bipolar(),
                    random,
                }
            })
            .collect();
        Self {
            voices,
            drift,
            clock: 0,
            turn: (rate * 0.8) as u32 / DRIFT_FRAMES * DRIFT_FRAMES,
        }
    }

    /// The next sample for both sides. `step` is cycles per frame.
    pub fn next(&mut self, step: f64, mut wave: impl FnMut(f64, f64) -> f64) -> [f64; 2] {
        let mut out = [0.0; 2];
        let moving = self.clock.is_multiple_of(DRIFT_FRAMES);
        let t = f64::from(self.clock) / f64::from(self.turn.max(1));
        let eased = t * t * (3.0 - 2.0 * t);
        for voice in &mut self.voices {
            if moving {
                let wander = voice.from + (voice.to - voice.from) * eased;
                voice.ratio = libm::pow(2.0, (voice.cents + wander * self.drift) / 1200.0);
            }
            let step = (step * voice.ratio).min(0.45);
            let x = wave(voice.phase, step);
            out[0] += x * voice.sides[0];
            out[1] += x * voice.sides[1];
            voice.phase = (voice.phase + step) % 1.0;
        }
        self.clock += 1;
        if self.clock >= self.turn.max(DRIFT_FRAMES) {
            self.clock = 0;
            for voice in &mut self.voices {
                voice.from = voice.to;
                voice.to = voice.random.bipolar();
            }
        }
        out
    }
}
