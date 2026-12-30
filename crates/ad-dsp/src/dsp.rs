//! Synthesis primitives.

use core::f64::consts::{PI, TAU};

use rand_chacha::ChaCha8Rng;
use rand_core::{Rng, SeedableRng};

/// Mix values into a new seed (SplitMix64), so that every variation, layer and
/// purpose has its own random stream and adding one does not disturb another.
pub fn derive_seed(parts: &[u64]) -> u64 {
    parts.iter().fold(0x9E37_79B9_7F4A_7C15, |acc, part| {
        let mut z = acc ^ part.wrapping_add(0x9E37_79B9_7F4A_7C15);
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    })
}

pub struct Random(ChaCha8Rng);

impl Random {
    pub fn new(seed: u64) -> Self {
        Self(ChaCha8Rng::seed_from_u64(seed))
    }

    /// Uniform in -1..1.
    pub fn bipolar(&mut self) -> f64 {
        f64::from(self.0.next_u32()) / f64::from(u32::MAX) * 2.0 - 1.0
    }
}

/// Correction that removes most aliasing from a step in a waveform.
fn poly_blep(phase: f64, step: f64) -> f64 {
    if phase < step {
        let x = phase / step;
        2.0 * x - x * x - 1.0
    } else if phase > 1.0 - step {
        let x = (phase - 1.0) / step;
        x * x + 2.0 * x + 1.0
    } else {
        0.0
    }
}

/// The same for a corner (a step in the slope).
fn poly_blamp(phase: f64, step: f64) -> f64 {
    if phase < step {
        let x = phase / step - 1.0;
        -x * x * x / 3.0
    } else if phase > 1.0 - step {
        let x = (phase - 1.0) / step + 1.0;
        x * x * x / 3.0
    } else {
        0.0
    }
}

pub fn sine(phase: f64) -> f64 {
    libm::sin(TAU * phase)
}

pub fn saw(phase: f64, step: f64) -> f64 {
    2.0 * phase - 1.0 - poly_blep(phase, step)
}

pub fn square(phase: f64, step: f64) -> f64 {
    let naive = if phase < 0.5 { 1.0 } else { -1.0 };
    naive + poly_blep(phase, step) - poly_blep((phase + 0.5) % 1.0, step)
}

pub fn triangle(phase: f64, step: f64) -> f64 {
    let naive = 1.0 - 4.0 * libm::fabs(phase - 0.5);
    naive + 4.0 * step * (poly_blamp(phase, step) - poly_blamp((phase + 0.5) % 1.0, step))
}

/// Paul Kellet's pink filter and a leaky integrator for brown noise.
#[derive(Default)]
pub struct NoiseColour {
    pink: [f64; 3],
    brown: f64,
}

impl NoiseColour {
    pub fn pink(&mut self, white: f64) -> f64 {
        self.pink[0] = 0.997_65 * self.pink[0] + white * 0.099_046;
        self.pink[1] = 0.963 * self.pink[1] + white * 0.296_516_4;
        self.pink[2] = 0.57 * self.pink[2] + white * 1.052_691_3;
        (self.pink[0] + self.pink[1] + self.pink[2] + white * 0.1848) * 0.2
    }

    pub fn brown(&mut self, white: f64) -> f64 {
        self.brown = (self.brown + 0.02 * white) / 1.02;
        self.brown * 3.5
    }
}

#[derive(Debug, Clone, Copy)]
pub enum Response {
    Low,
    High,
    Band,
}

/// Topology-preserving state-variable filter; stable while the cutoff moves.
#[derive(Default)]
pub struct Svf {
    ic1: f64,
    ic2: f64,
}

impl Svf {
    pub fn process(
        &mut self,
        input: f64,
        cutoff: f64,
        q: f64,
        rate: f64,
        response: Response,
    ) -> f64 {
        let g = libm::tan(PI * cutoff.clamp(20.0, rate * 0.45) / rate);
        let k = 1.0 / q.clamp(0.1, 20.0);
        let a1 = 1.0 / (1.0 + g * (g + k));
        let a2 = g * a1;
        let v3 = input - self.ic2;
        let v1 = a1 * self.ic1 + a2 * v3;
        let v2 = self.ic2 + a2 * self.ic1 + g * a2 * v3;
        self.ic1 = 2.0 * v1 - self.ic1;
        self.ic2 = 2.0 * v2 - self.ic2;
        match response {
            Response::Low => v2,
            // Scaled by k so the band-pass peak stays near unity at any Q.
            Response::Band => v1 * k,
            Response::High => input - k * v1 - v2,
        }
    }
}

/// Removes any constant offset.
#[derive(Default)]
pub struct DcBlocker {
    x: f64,
    y: f64,
}

impl DcBlocker {
    pub fn process(&mut self, input: f64) -> f64 {
        self.y = input - self.x + 0.999 * self.y;
        self.x = input;
        self.y
    }
}

/// Linear interpolation through `[time, value]` points sorted by time.
pub fn curve(points: &[[f64; 2]], t: f64) -> f64 {
    let Some(first) = points.first() else {
        return 0.0;
    };
    let mut previous = *first;
    for point in points {
        if t <= point[0] {
            let span = point[0] - previous[0];
            if span <= 0.0 {
                return point[1];
            }
            return previous[1] + (point[1] - previous[1]) * (t - previous[0]) / span;
        }
        previous = *point;
    }
    previous[1]
}
