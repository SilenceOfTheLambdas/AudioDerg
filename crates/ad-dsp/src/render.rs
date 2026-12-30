//! Turns a recipe into samples: mono, or stereo if any layer is panned.

use crate::dsp::{self, DcBlocker, NoiseColour, Random, Response, Svf, derive_seed};
use crate::recipe::{Drive, DriveKind, FilterKind, Layer, Recipe, Source};

/// -0.3 dBFS.
pub(crate) const CEILING: f64 = 0.966;
/// Fades at both ends, so no sound starts or stops with a click.
pub(crate) const EDGE_SECS: f64 = 0.002;

#[derive(Debug, Clone, PartialEq)]
pub struct Rendered {
    /// Interleaved.
    pub samples: Vec<f32>,
    pub channels: u16,
    pub peak: f32,
    /// Decibels the peak guard took off, 0 if it did nothing.
    pub limited_db: f32,
}

fn clip(x: f64, kind: DriveKind, amount: f64) -> f64 {
    let pre = 1.0 + amount;
    match kind {
        DriveKind::Soft => libm::tanh(x * pre) / libm::tanh(pre),
        DriveKind::Hard => (x * pre).clamp(-1.0, 1.0),
        DriveKind::Crush => {
            let levels = libm::pow(2.0, (8.0 - amount).clamp(1.0, 8.0));
            libm::round(x * levels) / levels
        }
    }
}

/// Drive with 2x oversampling: clip a midpoint as well and average, which
/// softens the harshest aliasing for very little cost.
#[derive(Default)]
pub(crate) struct Driver {
    previous: f64,
}

impl Driver {
    pub(crate) fn process(&mut self, x: f64, drive: &Drive) -> f64 {
        if drive.amount <= 0.0 {
            return x;
        }
        let middle = 0.5 * (self.previous + x);
        self.previous = x;
        0.5 * (clip(middle, drive.kind, drive.amount) + clip(x, drive.kind, drive.amount))
    }
}

/// Attack, decay, sustain, release over a layer position `t` in 0..1.
pub(crate) fn envelope([attack, decay, sustain, release]: [f64; 4], t: f64) -> f64 {
    let body = if t < attack {
        t / attack
    } else if t < attack + decay {
        1.0 + (sustain - 1.0) * (t - attack) / decay
    } else {
        sustain
    };
    let left = 1.0 - t;
    if left < release {
        // Squared gives a natural-sounding tail.
        let x = left / release;
        body * x * x
    } else {
        body
    }
}

fn render_layer(out: &mut [f64], layer: &Layer, seed: u64, rate: f64) {
    let total = out.len();
    let start = ((layer.delay.clamp(0.0, 1.0) * total as f64) as usize).min(total);
    let length = ((layer.length.clamp(0.0, 1.0) * total as f64) as usize).min(total - start);
    if length == 0 {
        return;
    }
    let mut random = Random::new(seed);
    let mut colour = NoiseColour::default();
    let mut filter = Svf::default();
    let mut driver = Driver { previous: 0.0 };
    let mut phase = 0.0;
    let edge = (EDGE_SECS * rate).min(length as f64 / 4.0).max(1.0);
    for (i, slot) in out[start..start + length].iter_mut().enumerate() {
        let t = i as f64 / length as f64;
        let secs = i as f64 / rate;
        let wobble = layer
            .lfo
            .as_ref()
            .map_or(0.0, |l| dsp::sine((secs * l.rate) % 1.0));
        let mut semitones = dsp::curve(&layer.pitch, t);
        if let Some(lfo) = &layer.lfo {
            semitones += wobble * lfo.pitch;
        }
        let freq = (layer.freq * libm::pow(2.0, semitones / 12.0)).clamp(0.0, rate * 0.45);
        let step = freq / rate;
        let mut x = match layer.source {
            Source::Sine => dsp::sine(phase),
            Source::Triangle => dsp::triangle(phase, step),
            Source::Square => dsp::square(phase, step),
            Source::Saw => dsp::saw(phase, step),
            Source::White => random.bipolar(),
            Source::Pink => colour.pink(random.bipolar()),
            Source::Brown => colour.brown(random.bipolar()),
        };
        phase = (phase + step) % 1.0;
        if let Some(f) = &layer.filter {
            let cutoff = f.cutoff * libm::pow(2.0, dsp::curve(&f.sweep, t));
            let response = match f.kind {
                FilterKind::Low => Response::Low,
                FilterKind::High => Response::High,
                FilterKind::Band => Response::Band,
            };
            x = filter.process(x, cutoff, f.q, rate, response);
        }
        let mut amp = envelope(layer.env, t);
        if layer.repeat > 0.0 {
            let pulse = (secs * layer.repeat) % 1.0;
            amp *= (pulse * 40.0).min(1.0) * libm::exp(-6.0 * pulse);
        }
        if let Some(lfo) = &layer.lfo {
            amp *= 1.0 - lfo.amp.clamp(0.0, 1.0) * (0.5 + 0.5 * wobble);
        }
        x *= amp;
        if let Some(drive) = &layer.drive {
            x = driver.process(x, drive);
        }
        let fade = (i as f64 / edge)
            .min((length - 1 - i) as f64 / edge)
            .min(1.0);
        *slot += x * fade * layer.gain;
    }
}

/// The master chain, applied to one channel.
fn finish(mix: &mut [f64], recipe: &Recipe, rate: f64) {
    let master = Drive {
        kind: DriveKind::Soft,
        amount: recipe.master.drive,
    };
    let mut driver = Driver { previous: 0.0 };
    let mut blocker = DcBlocker::default();
    let edge = (EDGE_SECS * rate).max(1.0);
    let length = mix.len();
    for (i, x) in mix.iter_mut().enumerate() {
        let shaped = blocker.process(driver.process(*x, &master)) * recipe.master.gain;
        // The blocker leaves a little offset behind; fade that out too.
        *x = shaped * ((length - 1 - i) as f64 / edge).min(1.0);
        if !x.is_finite() {
            *x = 0.0;
        }
    }
}

pub fn render(recipe: &Recipe) -> Rendered {
    let rate = f64::from(recipe.sample_rate);
    let frames = recipe.frames as usize;
    let channels = if recipe.layers.iter().any(|l| l.pan != 0.0) {
        2
    } else {
        1
    };
    let mut mix = vec![vec![0.0_f64; frames]; channels];
    let mut layer_buffer = vec![0.0_f64; if channels == 2 { frames } else { 0 }];
    for (index, layer) in recipe.layers.iter().enumerate() {
        let seed = derive_seed(&[recipe.seed, u64::from(recipe.variation), index as u64, 1]);
        if let [mono] = mix.as_mut_slice() {
            render_layer(mono, layer, seed, rate);
            continue;
        }
        layer_buffer.fill(0.0);
        render_layer(&mut layer_buffer, layer, seed, rate);
        // Balance law: centred layers keep the level they have in mono.
        let pan = layer.pan.clamp(-1.0, 1.0);
        for (side, weight) in mix
            .iter_mut()
            .zip([(1.0 - pan).min(1.0), (1.0 + pan).min(1.0)])
        {
            for (out, x) in side.iter_mut().zip(&layer_buffer) {
                *out += x * weight;
            }
        }
    }
    for side in &mut mix {
        finish(side, recipe, rate);
    }
    let peak = mix
        .iter()
        .flatten()
        .fold(0.0_f64, |m, x| m.max(libm::fabs(*x)));
    let scale = if peak > CEILING { CEILING / peak } else { 1.0 };
    let samples = (0..frames)
        .flat_map(|i| mix.iter().map(move |side| side[i]))
        .map(|x| (x * scale) as f32)
        .collect();
    Rendered {
        samples,
        channels: channels as u16,
        peak: (peak * scale) as f32,
        limited_db: (-20.0 * libm::log10(scale)) as f32,
    }
}
