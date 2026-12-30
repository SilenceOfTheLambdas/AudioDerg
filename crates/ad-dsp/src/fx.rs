//! Effects with a memory: chorus, echo, comb and room.

use crate::dsp;

/// Values this small only slow the processor down.
fn settle(x: f64) -> f64 {
    if libm::fabs(x) < 1e-15 { 0.0 } else { x }
}

struct Line {
    buffer: Vec<f64>,
    at: usize,
}

impl Line {
    fn new(frames: usize) -> Self {
        Self {
            buffer: vec![0.0; frames.max(2)],
            at: 0,
        }
    }

    fn write(&mut self, x: f64) {
        self.buffer[self.at] = settle(x);
        self.at = (self.at + 1) % self.buffer.len();
    }

    /// The oldest value.
    fn end(&self) -> f64 {
        self.buffer[self.at]
    }

    /// What was written `delay` frames ago, between samples if need be.
    fn read(&self, delay: f64) -> f64 {
        let length = self.buffer.len();
        let delay = delay.clamp(1.0, (length - 1) as f64);
        let whole = delay as usize;
        let near = self.buffer[(self.at + length - whole) % length];
        let far = self.buffer[(self.at + 2 * length - whole - 1) % length];
        near + (far - near) * (delay - whole as f64)
    }
}

/// Two copies on moving delays, a quarter turn apart.
pub struct Chorus {
    lines: [Line; 2],
    phase: f64,
    rate: f64,
}

impl Chorus {
    pub fn new(rate: f64) -> Self {
        let line = || Line::new((0.03 * rate) as usize);
        Self {
            lines: [line(), line()],
            phase: 0.0,
            rate,
        }
    }

    pub fn process(&mut self, input: [f64; 2], speed: f64, depth: f64, mix: f64) -> [f64; 2] {
        self.phase = (self.phase + speed / self.rate) % 1.0;
        let mut out = input;
        for (side, line) in self.lines.iter_mut().enumerate() {
            line.write(input[side]);
            let sway = dsp::sine((self.phase + 0.25 * side as f64) % 1.0);
            let wet = line.read((0.012 + 0.008 * depth * sway) * self.rate);
            out[side] = input[side] * (1.0 - 0.5 * mix) + wet * mix * 0.7;
        }
        out
    }
}

/// Repeats that lose their brightness as they go.
pub struct Echo {
    lines: [Line; 2],
    dull: [f64; 2],
    rate: f64,
}

impl Echo {
    pub fn new(seconds: f64, rate: f64) -> Self {
        let line = || Line::new((seconds * rate) as usize);
        Self {
            lines: [line(), line()],
            dull: [0.0; 2],
            rate,
        }
    }

    /// `tone` is where the repeats start to lose their highs, in Hz.
    pub fn process(&mut self, input: [f64; 2], feedback: f64, tone: f64, mix: f64) -> [f64; 2] {
        let soften = 1.0 - libm::exp(-core::f64::consts::TAU * tone / self.rate);
        let mut out = input;
        for side in 0..2 {
            let line = &mut self.lines[side];
            let back = line.end();
            self.dull[side] = settle(self.dull[side] + soften * (back - self.dull[side]));
            line.write(input[side] + self.dull[side] * feedback);
            out[side] = input[side] + self.dull[side] * mix;
        }
        out
    }
}

/// A short echo tuned to a note, which rings like a string or pipe.
pub struct Comb {
    lines: [Line; 2],
    dull: [f64; 2],
    rate: f64,
}

impl Comb {
    pub const LOWEST: f64 = 20.0;

    pub fn new(rate: f64) -> Self {
        let line = || Line::new((rate / Self::LOWEST) as usize + 2);
        Self {
            lines: [line(), line()],
            dull: [0.0; 2],
            rate,
        }
    }

    pub fn process(&mut self, input: [f64; 2], freq: f64, feedback: f64, mix: f64) -> [f64; 2] {
        let mut out = input;
        // The averaging below adds half a frame.
        let delay = self.rate / freq.max(Self::LOWEST) - 0.5;
        for side in 0..2 {
            let line = &mut self.lines[side];
            let back = line.read(delay);
            let soft = 0.5 * (back + self.dull[side]);
            self.dull[side] = back;
            let ring = input[side] + soft * feedback;
            line.write(ring);
            out[side] = input[side] * (1.0 - mix) + ring * mix;
        }
        out
    }
}

/// Freeverb's arrangement (Jezar at Dreampoint, public domain): eight damped
/// combs side by side, then four all-passes. Sizes are for 44.1 kHz.
pub struct Room {
    combs: [Vec<(Line, f64)>; 2],
    passes: [Vec<Line>; 2],
}

const COMBS: [usize; 8] = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
const PASSES: [usize; 4] = [556, 441, 341, 225];
/// How much longer the right side's delays are.
const SPREAD: usize = 23;

impl Room {
    pub fn new(rate: f64) -> Self {
        let sized = |n: usize| Line::new((n as f64 * rate / 44_100.0) as usize);
        Self {
            combs: [0, SPREAD].map(|s| COMBS.iter().map(|n| (sized(n + s), 0.0)).collect()),
            passes: [0, SPREAD].map(|s| PASSES.iter().map(|n| sized(n + s)).collect()),
        }
    }

    /// `size`, `damp` and `mix` from 0 to 1.
    pub fn process(&mut self, input: [f64; 2], size: f64, damp: f64, mix: f64) -> [f64; 2] {
        let feedback = 0.7 + 0.28 * size;
        let damp = damp * 0.8;
        let fed = (input[0] + input[1]) * 0.015;
        let mut out = input;
        for side in 0..2 {
            let mut wet = 0.0;
            for (line, dull) in &mut self.combs[side] {
                let back = line.end();
                *dull = settle(back * (1.0 - damp) + *dull * damp);
                line.write(fed + *dull * feedback);
                wet += back;
            }
            for line in &mut self.passes[side] {
                let back = line.end();
                line.write(wet + back * 0.5);
                wet = back - wet;
            }
            out[side] = input[side] * (1.0 - 0.6 * mix) + wet * mix * 3.0;
        }
        out
    }
}
