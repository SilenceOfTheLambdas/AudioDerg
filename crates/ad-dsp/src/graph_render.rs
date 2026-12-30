//! Renders a [`Graph`]: engine 2. Modules run in order, one short block at a
//! time, so memory stays small however long the sound is.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::dsp::{self, DcBlocker, NoiseColour, Random, Response, Svf, derive_seed};
use crate::fx::{Chorus, Comb, Echo, Room};
use crate::graph::{Graph, GraphError, LfoShape, Module, NoiseKind, Port, Shaper, Wave};
use crate::recipe::{Drive, DriveKind, FilterKind, Source};
use crate::render::{CEILING, Driver, EDGE_SECS, Rendered};
use crate::tone::{Drawn, Unison, wave};
use crate::{MAX_DURATION_SECS, MIN_DURATION_SECS, SAMPLE_RATE};

/// Increase whenever a change alters rendered output.
pub const GRAPH_ENGINE_VERSION: u32 = 2;
const BLOCK: usize = 256;
/// Levels in a [`Scope`].
const SCOPE: usize = 48;

/// Everything needed to make one sound again.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphRecipe {
    pub engine_version: u32,
    /// Of this variation: the same graph and seed as variation 0 give the
    /// same sound.
    pub seed: u32,
    pub variation: u32,
    pub frames: u32,
    pub sample_rate: u32,
    /// Semitones, applied to everything with a pitch.
    pub pitch: f64,
    /// Already varied.
    pub graph: Graph,
}

impl GraphRecipe {
    pub fn new(
        graph: Graph,
        seed: u32,
        variation: u32,
        secs: f64,
        pitch: f64,
        randomness: f64,
    ) -> Result<Self, GraphError> {
        let secs = if secs.is_finite() {
            secs.clamp(MIN_DURATION_SECS, MAX_DURATION_SECS)
        } else {
            1.0
        };
        let pitch = if pitch.is_finite() {
            pitch.clamp(-24.0, 24.0)
        } else {
            0.0
        };
        Ok(Self {
            engine_version: GRAPH_ENGINE_VERSION,
            seed: if variation == 0 {
                seed
            } else {
                derive_seed(&[u64::from(seed), u64::from(variation), 6]) as u32
            },
            variation,
            frames: libm::round(secs * f64::from(SAMPLE_RATE)) as u32,
            sample_rate: SAMPLE_RATE,
            pitch,
            graph: graph
                .checked()?
                .varied(u64::from(seed), variation, randomness),
        })
    }
}

/// A library sound for a sample module, interleaved at the recipe's rate.
#[derive(Debug, Clone, Copy)]
pub struct Sampled<'a> {
    pub samples: &'a [f32],
    pub channels: u16,
}

/// How loud one module is through the sound, for the picture on it.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
pub struct Scope {
    pub node: u32,
    pub levels: Vec<f32>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct GraphRender {
    /// The finished sound.
    pub finished: Rendered,
    /// Before trimming, fades, looping and reversing, on the curves' timeline.
    pub raw: Rendered,
    pub scopes: Vec<Scope>,
}

/// What a module remembers between blocks.
enum State<'a> {
    Oscillator(Box<Unison>, Option<Box<Drawn>>),
    Noise(Box<Random>, NoiseColour),
    Sample(Option<Sampled<'a>>, f64),
    Filter([Svf; 2]),
    Drive([Driver; 2]),
    Ring(f64),
    Level,
    Echo(Echo),
    Room(Box<Room>),
    Comb(Comb),
    Chorus(Chorus),
    Curve,
    Lfo(Box<Random>, f64, [f64; 2]),
    Output,
}

struct Running<'a> {
    module: &'a Module,
    state: State<'a>,
    /// Sound inputs, as positions in the running order.
    inputs: Vec<usize>,
    /// Port, position, depth.
    moves: Vec<(Port, usize, f64)>,
    stereo: bool,
    out: [Vec<f64>; 2],
    levels: Vec<f32>,
}

fn state<'a>(
    module: &Module,
    seed: u64,
    rate: f64,
    samples: &HashMap<&str, Sampled<'a>>,
) -> State<'a> {
    match module {
        Module::Oscillator {
            wave,
            into,
            voices,
            detune,
            width,
            drift,
            table,
            ..
        } => State::Oscillator(
            Box::new(Unison::new(seed, *voices, *detune, *width, *drift, rate)),
            (*wave == Wave::Drawn || *into == Wave::Drawn).then(|| Box::new(Drawn::new(table))),
        ),
        Module::Noise { .. } => State::Noise(Box::new(Random::new(seed)), NoiseColour::default()),
        Module::Sample {
            asset_id, start, ..
        } => {
            let sample = samples
                .get(asset_id.as_str())
                .copied()
                .filter(|s| s.channels > 0 && !s.samples.is_empty());
            let frames = sample.map_or(0, |s| s.samples.len() / usize::from(s.channels));
            State::Sample(sample, start * frames as f64)
        }
        Module::Filter { .. } => State::Filter(Default::default()),
        Module::Drive { .. } => State::Drive(Default::default()),
        Module::Ring { .. } => State::Ring(0.0),
        Module::Level { .. } => State::Level,
        Module::Echo { time, .. } => State::Echo(Echo::new(*time, rate)),
        Module::Room { .. } => State::Room(Box::new(Room::new(rate))),
        Module::Comb { .. } => State::Comb(Comb::new(rate)),
        Module::Chorus { .. } => State::Chorus(Chorus::new(rate)),
        Module::Curve { .. } => State::Curve,
        Module::Lfo { .. } => {
            let mut random = Random::new(seed);
            let turns = [random.bipolar(), random.bipolar()];
            State::Lfo(Box::new(random), 0.0, turns)
        }
        Module::Output { .. } => State::Output,
    }
}

fn makes_stereo(module: &Module, samples: &HashMap<&str, Sampled<'_>>) -> bool {
    match module {
        Module::Oscillator { voices, width, .. } => *voices > 1 && *width > 0.0,
        Module::Level { pan, .. } => *pan != 0.0,
        Module::Room { .. } | Module::Chorus { .. } => true,
        Module::Sample { asset_id, .. } => samples
            .get(asset_id.as_str())
            .is_some_and(|s| s.channels > 1),
        _ => false,
    }
}

fn shaped(kind: Shaper, driver: &mut Driver, x: f64, amount: f64) -> f64 {
    let kind = match kind {
        Shaper::Soft => DriveKind::Soft,
        Shaper::Hard => DriveKind::Hard,
        Shaper::Crush => DriveKind::Crush,
        // Peaks turn back on themselves instead of flattening.
        Shaper::Fold => return dsp::sine((x * (0.25 + 0.25 * amount)) % 1.0),
    };
    driver.process(x, &Drive { kind, amount })
}

impl Running<'_> {
    /// What this module does to a port it moves, at frame `i` of the block.
    fn signal(&self, i: usize) -> f64 {
        if self.stereo {
            0.5 * (self.out[0][i] + self.out[1][i])
        } else {
            self.out[0][i]
        }
    }

    /// The signal as a level from 0 to 1.
    fn level(&self, i: usize) -> f64 {
        let v = self.signal(i);
        match self.module {
            Module::Curve { .. } => v.clamp(0.0, 1.0),
            _ => (0.5 + 0.5 * v).clamp(0.0, 1.0),
        }
    }

    fn block(
        &mut self,
        before: &[Running<'_>],
        first: usize,
        frames: usize,
        total: usize,
        rate: f64,
    ) {
        let mut out = std::mem::take(&mut self.out);
        let moved = |port: Port, i: usize| -> f64 {
            self.moves
                .iter()
                .filter(|m| m.0 == port)
                .map(|(_, at, depth)| before[*at].signal(i) * depth)
                .sum()
        };
        let ratio = |i: usize| {
            let semitones = moved(Port::Pitch, i);
            if semitones == 0.0 {
                1.0
            } else {
                libm::pow(2.0, semitones / 12.0)
            }
        };
        for i in 0..frames {
            let mut x = [0.0; 2];
            for at in &self.inputs {
                let input = &before[*at];
                x[0] += input.out[0][i];
                x[1] += input.out[usize::from(input.stereo)][i];
            }
            let extra = moved(Port::Amount, i);
            let y = match (&mut self.state, self.module) {
                (
                    State::Oscillator(unison, drawn),
                    Module::Oscillator {
                        wave: first,
                        into,
                        morph,
                        freq,
                        ..
                    },
                ) => {
                    let one = |kind: Wave, phase: f64, step: f64| match kind {
                        Wave::Sine => wave(Source::Sine, phase, step),
                        Wave::Triangle => wave(Source::Triangle, phase, step),
                        Wave::Square => wave(Source::Square, phase, step),
                        Wave::Saw => wave(Source::Saw, phase, step),
                        Wave::Drawn => drawn.as_ref().map_or(0.0, |d| d.at(phase, step)),
                    };
                    let morph = (morph + extra).clamp(0.0, 1.0);
                    let step = (freq * ratio(i) / rate).clamp(0.0, 0.45);
                    unison.next(step, |phase, step| {
                        let a = one(*first, phase, step);
                        if morph > 0.0 {
                            a + (one(*into, phase, step) - a) * morph
                        } else {
                            a
                        }
                    })
                }
                (State::Noise(random, colour), Module::Noise { colour: kind }) => {
                    let white = random.bipolar();
                    [match kind {
                        NoiseKind::White => white,
                        NoiseKind::Pink => colour.pink(white),
                        NoiseKind::Brown => colour.brown(white),
                    }; 2]
                }
                (State::Sample(Some(sample), place), Module::Sample { pitch, looped, .. }) => {
                    let channels = usize::from(sample.channels);
                    let length = sample.samples.len() / channels;
                    let at = |frame: usize, side: usize| -> f64 {
                        let frame = if *looped { frame % length } else { frame };
                        sample
                            .samples
                            .get(frame * channels + side.min(channels - 1))
                            .copied()
                            .map_or(0.0, f64::from)
                    };
                    let whole = *place as usize;
                    let part = *place - whole as f64;
                    let y = [0, 1].map(|s| at(whole, s) + (at(whole + 1, s) - at(whole, s)) * part);
                    *place += libm::pow(2.0, pitch / 12.0) * ratio(i);
                    if *looped {
                        *place %= length as f64;
                    }
                    y
                }
                (State::Filter(filters), Module::Filter { kind, cutoff, q }) => {
                    let octaves = moved(Port::Cutoff, i);
                    let cutoff = cutoff * libm::pow(2.0, octaves);
                    let response = match kind {
                        FilterKind::Low => Response::Low,
                        FilterKind::High => Response::High,
                        FilterKind::Band => Response::Band,
                    };
                    let left = filters[0].process(x[0], cutoff, *q, rate, response);
                    let right = if self.stereo {
                        filters[1].process(x[1], cutoff, *q, rate, response)
                    } else {
                        left
                    };
                    [left, right]
                }
                (
                    State::Drive(drivers),
                    Module::Drive {
                        kind,
                        amount,
                        mix,
                        level,
                    },
                ) => {
                    let amount = (amount + extra).clamp(0.0, 20.0);
                    [0, 1].map(|s| {
                        let wet = shaped(*kind, &mut drivers[s], x[s], amount);
                        (x[s] + (wet - x[s]) * mix) * level
                    })
                }
                (State::Ring(phase), Module::Ring { freq, mix }) => {
                    *phase = (*phase + freq * ratio(i) / rate) % 1.0;
                    let mix = (mix + extra).clamp(0.0, 1.0);
                    let by = 1.0 - mix + mix * dsp::sine(*phase);
                    [x[0] * by, x[1] * by]
                }
                (State::Level, Module::Level { gain, pan }) => {
                    let level = self.moves.iter().fold(*gain, |level, (_, at, depth)| {
                        // A negative depth ducks instead.
                        let v = before[*at].level(i);
                        let v = if *depth < 0.0 { 1.0 - v } else { v };
                        level * (1.0 - depth.abs() * (1.0 - v))
                    });
                    [
                        x[0] * level * (1.0 - pan).min(1.0),
                        x[1] * level * (1.0 + pan).min(1.0),
                    ]
                }
                (
                    State::Echo(echo),
                    Module::Echo {
                        feedback,
                        tone,
                        mix,
                        ..
                    },
                ) => echo.process(x, *feedback, *tone, (mix + extra).clamp(0.0, 1.0)),
                (State::Room(room), Module::Room { size, damp, mix }) => {
                    room.process(x, *size, *damp, (mix + extra).clamp(0.0, 1.0))
                }
                (
                    State::Comb(comb),
                    Module::Comb {
                        freq,
                        feedback,
                        mix,
                    },
                ) => {
                    let mix = (mix + extra).clamp(0.0, 1.0);
                    comb.process(x, freq * ratio(i), *feedback, mix)
                }
                (State::Chorus(chorus), Module::Chorus { rate, depth, mix }) => {
                    chorus.process(x, *rate, *depth, (mix + extra).clamp(0.0, 1.0))
                }
                (State::Curve, Module::Curve { points }) => {
                    [dsp::curve(points, (first + i) as f64 / total as f64); 2]
                }
                (State::Lfo(random, phase, turns), Module::Lfo { shape, rate: speed }) => {
                    let p = *phase;
                    let y = match shape {
                        LfoShape::Sine => dsp::sine(p),
                        LfoShape::Triangle => 1.0 - 4.0 * libm::fabs(p - 0.5),
                        LfoShape::Square => {
                            if p < 0.5 {
                                1.0
                            } else {
                                -1.0
                            }
                        }
                        LfoShape::Ramp => 1.0 - 2.0 * p,
                        LfoShape::Pulse => 2.0 * (p * 40.0).min(1.0) * libm::exp(-6.0 * p) - 1.0,
                        LfoShape::Wander => {
                            turns[0] + (turns[1] - turns[0]) * p * p * (3.0 - 2.0 * p)
                        }
                        LfoShape::Steps => turns[0],
                    };
                    *phase += speed / rate;
                    if *phase >= 1.0 {
                        *phase %= 1.0;
                        *turns = [turns[1], random.bipolar()];
                    }
                    [y; 2]
                }
                // The output adds up its inputs. A missing sample is silent.
                _ => x,
            };
            out[0][i] = if y[0].is_finite() { y[0] } else { 0.0 };
            if self.stereo {
                out[1][i] = if y[1].is_finite() { y[1] } else { 0.0 };
            }
        }
        for i in 0..frames {
            let at = (first + i) * SCOPE / total;
            let peak = libm::fabs(out[0][i]).max(if self.stereo {
                libm::fabs(out[1][i])
            } else {
                0.0
            });
            self.levels[at] = self.levels[at].max(peak as f32);
        }
        self.out = out;
    }
}

struct Finish {
    gain: f64,
    drive: f64,
    start: f64,
    end: f64,
    fade_in: f64,
    fade_out: f64,
    blend: f64,
    reverse: bool,
}

/// The output's drive, offset removal and gain, with soft ends.
fn master(side: &mut [f64], set: &Finish, rate: f64) {
    let drive = Drive {
        kind: DriveKind::Soft,
        amount: set.drive,
    };
    let mut driver = Driver::default();
    let mut blocker = DcBlocker::default();
    let edge = (EDGE_SECS * rate).max(1.0);
    let length = side.len();
    for (i, x) in side.iter_mut().enumerate() {
        let shaped = blocker.process(driver.process(*x, &drive)) * set.gain;
        let ends = (i as f64 / edge).min((length - 1 - i) as f64 / edge);
        *x = shaped * ends.min(1.0);
    }
}

/// Trim, fades, seamless loop and reverse.
fn cut(side: &[f64], set: &Finish, rate: f64) -> Vec<f64> {
    let frames = side.len();
    let start = (set.start * frames as f64) as usize;
    let end = (libm::round(set.end * frames as f64) as usize).clamp(start + 1, frames);
    let mut out = side[start..end].to_vec();
    let length = out.len();
    let blend = ((set.blend * length as f64) as usize).min(length / 2);
    if blend > 0 {
        // Constant power, as the two ends are unrelated.
        for i in 0..blend {
            let turn = i as f64 / blend as f64 * 0.25;
            out[i] = out[i] * dsp::sine(turn) + out[length - blend + i] * dsp::sine(turn + 0.25);
        }
        out.truncate(length - blend);
    } else {
        let edge = EDGE_SECS * rate;
        let into = (set.fade_in * length as f64).max(if start > 0 { edge } else { 0.0 });
        let away = (set.fade_out * length as f64).max(if end < frames { edge } else { 0.0 });
        let ease = |t: f64| {
            let t = t.min(1.0);
            t * t * (3.0 - 2.0 * t)
        };
        for (i, x) in out.iter_mut().enumerate() {
            if into > 0.0 {
                *x *= ease(i as f64 / into);
            }
            if away > 0.0 {
                *x *= ease((length - 1 - i) as f64 / away);
            }
        }
    }
    if set.reverse {
        out.reverse();
    }
    out
}

fn peak(sides: &[Vec<f64>]) -> f64 {
    sides
        .iter()
        .flatten()
        .fold(0.0, |m: f64, x| m.max(libm::fabs(*x)))
}

fn packed(sides: &[Vec<f64>], scale: f64) -> Rendered {
    let frames = sides.first().map_or(0, Vec::len);
    Rendered {
        samples: (0..frames)
            .flat_map(|i| sides.iter().map(move |s| (s[i] * scale) as f32))
            .collect(),
        channels: sides.len() as u16,
        peak: (peak(sides) * scale) as f32,
        limited_db: (-20.0 * libm::log10(scale)) as f32,
    }
}

pub fn render_graph(
    recipe: &GraphRecipe,
    samples: &HashMap<&str, Sampled<'_>>,
) -> Result<GraphRender, GraphError> {
    let graph = recipe.graph.clone().transposed(recipe.pitch);
    let rate = f64::from(recipe.sample_rate);
    let total = (recipe.frames as usize).max(1);
    let order = graph.order()?;
    let place: HashMap<u32, usize> = order
        .iter()
        .enumerate()
        .map(|(at, i)| (graph.nodes[*i].id, at))
        .collect();
    let mut running: Vec<Running<'_>> = Vec::with_capacity(order.len());
    for &i in &order {
        let node = &graph.nodes[i];
        let fed = || graph.wires.iter().filter(|w| w.to == node.id);
        let inputs: Vec<usize> = fed()
            .filter(|w| w.port == Port::In)
            .map(|w| place[&w.from])
            .collect();
        let seed = derive_seed(&[u64::from(recipe.seed), u64::from(node.id), 4]);
        running.push(Running {
            state: state(&node.module, seed, rate, samples),
            stereo: makes_stereo(&node.module, samples)
                || inputs.iter().any(|at| running[*at].stereo),
            moves: fed()
                .filter(|w| w.port != Port::In)
                .map(|w| (w.port, place[&w.from], w.amount))
                .collect(),
            inputs,
            module: &node.module,
            out: [vec![0.0; BLOCK], vec![0.0; BLOCK]],
            levels: vec![0.0; SCOPE],
        });
    }
    let last = running
        .iter()
        .position(|r| matches!(r.module, Module::Output { .. }))
        .ok_or(GraphError("A graph needs exactly one output."))?;
    let channels = 1 + usize::from(running[last].stereo);
    let mut sides = vec![Vec::with_capacity(total); channels];
    for first in (0..total).step_by(BLOCK) {
        let frames = BLOCK.min(total - first);
        for at in 0..running.len() {
            let (before, rest) = running.split_at_mut(at);
            rest[0].block(before, first, frames, total, rate);
        }
        for (side, out) in sides.iter_mut().zip(&running[last].out) {
            side.extend_from_slice(&out[..frames]);
        }
    }
    let Module::Output {
        gain,
        drive,
        start,
        end,
        fade_in,
        fade_out,
        blend,
        reverse,
    } = *running[last].module
    else {
        return Err(GraphError("A graph needs exactly one output."));
    };
    let set = Finish {
        gain,
        drive,
        start,
        end,
        fade_in,
        fade_out,
        blend,
        reverse,
    };
    for side in &mut sides {
        master(side, &set, rate);
    }
    let cut: Vec<Vec<f64>> = sides.iter().map(|s| cut(s, &set, rate)).collect();
    let loudest = peak(&cut);
    let scale = if loudest > CEILING {
        CEILING / loudest
    } else {
        1.0
    };
    Ok(GraphRender {
        finished: packed(&cut, scale),
        raw: packed(&sides, scale),
        scopes: running
            .iter()
            .zip(&order)
            .map(|(r, i)| Scope {
                node: graph.nodes[*i].id,
                levels: r.levels.clone(),
            })
            .collect(),
    })
}
