//! A sound as modules joined by wires: the data, its rules, and how the older
//! layer recipes become graphs. [`crate::graph_render`] turns one into samples.

use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::dsp::{Random, derive_seed};
use crate::recipe::{DriveKind, FilterKind, Layer, Master, Source};
use crate::tone::DRAWN_POINTS;

pub const MAX_NODES: usize = 64;
pub const MAX_WIRES: usize = 160;
const MAX_POINTS: usize = 32;
/// Shortest rise from silence that does not click.
const EDGE_SECS: f64 = 0.002;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Graph {
    pub nodes: Vec<Node>,
    pub wires: Vec<Wire>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Node {
    pub id: u32,
    /// Where the editor draws it.
    pub x: f64,
    pub y: f64,
    pub module: Module,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum Port {
    /// The sound input. Several wires add up.
    In,
    /// Semitones.
    Pitch,
    /// Octaves.
    Cutoff,
    /// How much of the level the wire controls, 0 to 1. Negative turns the
    /// level down as the signal rises.
    Level,
    /// Added to the module's main amount: morph, drive or mix.
    Amount,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Wire {
    pub from: u32,
    pub to: u32,
    pub port: Port,
    /// Depth, in the port's unit. Ignored by sound inputs.
    pub amount: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum Wave {
    Sine,
    Triangle,
    Square,
    Saw,
    /// The oscillator's own table.
    Drawn,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum NoiseKind {
    White,
    Pink,
    Brown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum Shaper {
    Soft,
    Hard,
    Crush,
    Fold,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum LfoShape {
    Sine,
    Triangle,
    Square,
    /// A falling saw.
    Ramp,
    /// A fast rise and an exponential fall, for repeated hits.
    Pulse,
    /// Smooth random movement.
    Wander,
    /// Random steps.
    Steps,
}

/// Frequencies in Hz, times in seconds unless they say otherwise, mixes 0 to 1.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(
    tag = "type",
    rename_all = "lowercase",
    rename_all_fields = "camelCase"
)]
#[ts(export)]
pub enum Module {
    Oscillator {
        wave: Wave,
        /// The wave that `morph` moves towards.
        into: Wave,
        morph: f64,
        freq: f64,
        voices: u8,
        /// Cents from the middle to the outermost voice.
        detune: f64,
        width: f64,
        /// Cents of slow wandering.
        drift: f64,
        /// One drawn cycle, -1 to 1.
        table: Vec<f64>,
    },
    Noise {
        colour: NoiseKind,
    },
    Sample {
        asset_id: String,
        /// Semitones.
        pitch: f64,
        /// Where to start, as a fraction of the sample.
        start: f64,
        looped: bool,
    },
    Filter {
        kind: FilterKind,
        cutoff: f64,
        q: f64,
    },
    Drive {
        kind: Shaper,
        /// 0 is clean.
        amount: f64,
        mix: f64,
        level: f64,
    },
    /// Multiplies by a sine.
    Ring {
        freq: f64,
        mix: f64,
    },
    Level {
        gain: f64,
        pan: f64,
    },
    Echo {
        time: f64,
        feedback: f64,
        tone: f64,
        mix: f64,
    },
    Room {
        size: f64,
        damp: f64,
        mix: f64,
    },
    Comb {
        freq: f64,
        feedback: f64,
        mix: f64,
    },
    Chorus {
        rate: f64,
        depth: f64,
        mix: f64,
    },
    /// `[time, value]`: time as a fraction of the sound, value -1 to 1.
    Curve {
        points: Vec<[f64; 2]>,
    },
    Lfo {
        shape: LfoShape,
        rate: f64,
    },
    /// Trim and fades are fractions of the sound.
    Output {
        gain: f64,
        drive: f64,
        start: f64,
        end: f64,
        fade_in: f64,
        fade_out: f64,
        /// How much of the end is blended into the start, so it loops
        /// without a seam.
        blend: f64,
        reverse: bool,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GraphError(pub &'static str);

impl std::fmt::Display for GraphError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.0)
    }
}

impl std::error::Error for GraphError {}

fn fix(value: &mut f64, min: f64, max: f64) {
    *value = if value.is_finite() {
        value.clamp(min, max)
    } else {
        min.max(0.0)
    };
}

impl Module {
    /// Ports a wire may end at.
    pub fn accepts(&self) -> &'static [Port] {
        match self {
            Self::Oscillator { .. } => &[Port::Pitch, Port::Amount],
            Self::Sample { .. } => &[Port::Pitch],
            Self::Noise { .. } | Self::Curve { .. } | Self::Lfo { .. } => &[],
            Self::Filter { .. } => &[Port::In, Port::Cutoff],
            Self::Ring { .. } | Self::Comb { .. } => &[Port::In, Port::Pitch, Port::Amount],
            Self::Level { .. } => &[Port::In, Port::Level],
            Self::Drive { .. } | Self::Echo { .. } | Self::Room { .. } | Self::Chorus { .. } => {
                &[Port::In, Port::Amount]
            }
            Self::Output { .. } => &[Port::In],
        }
    }

    /// Moves other modules rather than making sound.
    pub fn is_motion(&self) -> bool {
        matches!(self, Self::Curve { .. } | Self::Lfo { .. })
    }

    fn clamp(&mut self) {
        match self {
            Self::Oscillator {
                morph,
                freq,
                voices,
                detune,
                width,
                drift,
                table,
                ..
            } => {
                fix(morph, 0.0, 1.0);
                fix(freq, 1.0, 20_000.0);
                *voices = (*voices).clamp(1, 7);
                fix(detune, 0.0, 200.0);
                fix(width, 0.0, 1.0);
                fix(drift, 0.0, 100.0);
                if !table.is_empty() {
                    table.resize(DRAWN_POINTS, 0.0);
                }
                for v in table {
                    fix(v, -1.0, 1.0);
                }
            }
            Self::Noise { .. } => {}
            Self::Sample { pitch, start, .. } => {
                fix(pitch, -48.0, 48.0);
                fix(start, 0.0, 1.0);
            }
            Self::Filter { cutoff, q, .. } => {
                fix(cutoff, 10.0, 20_000.0);
                fix(q, 0.1, 30.0);
            }
            Self::Drive {
                amount, mix, level, ..
            } => {
                fix(amount, 0.0, 20.0);
                fix(mix, 0.0, 1.0);
                fix(level, 0.0, 4.0);
            }
            Self::Ring { freq, mix } => {
                fix(freq, 0.1, 20_000.0);
                fix(mix, 0.0, 1.0);
            }
            Self::Level { gain, pan } => {
                fix(gain, 0.0, 4.0);
                fix(pan, -1.0, 1.0);
            }
            Self::Echo {
                time,
                feedback,
                tone,
                mix,
            } => {
                fix(time, 0.01, 2.0);
                fix(feedback, 0.0, 0.95);
                fix(tone, 200.0, 20_000.0);
                fix(mix, 0.0, 1.0);
            }
            Self::Room { size, damp, mix } => {
                fix(size, 0.0, 1.0);
                fix(damp, 0.0, 1.0);
                fix(mix, 0.0, 1.0);
            }
            Self::Comb {
                freq,
                feedback,
                mix,
            } => {
                fix(freq, 20.0, 8000.0);
                fix(feedback, 0.0, 0.98);
                fix(mix, 0.0, 1.0);
            }
            Self::Chorus { rate, depth, mix } => {
                fix(rate, 0.01, 10.0);
                fix(depth, 0.0, 1.0);
                fix(mix, 0.0, 1.0);
            }
            Self::Curve { points } => {
                points.truncate(MAX_POINTS);
                for [t, v] in points.iter_mut() {
                    fix(t, 0.0, 1.0);
                    fix(v, -1.0, 1.0);
                }
                points.sort_by(|a, b| a[0].total_cmp(&b[0]));
            }
            Self::Lfo { rate, .. } => fix(rate, 0.01, 200.0),
            Self::Output {
                gain,
                drive,
                start,
                end,
                fade_in,
                fade_out,
                blend,
                ..
            } => {
                fix(gain, 0.0, 4.0);
                fix(drive, 0.0, 20.0);
                fix(start, 0.0, 0.99);
                fix(end, *start + 0.01, 1.0);
                fix(fade_in, 0.0, 1.0);
                fix(fade_out, 0.0, 1.0);
                fix(blend, 0.0, 0.5);
            }
        }
    }
}

impl Graph {
    /// Every number in range, and wires only where they make sense.
    pub fn checked(mut self) -> Result<Self, GraphError> {
        if self.nodes.len() > MAX_NODES || self.wires.len() > MAX_WIRES {
            return Err(GraphError("That graph has too many modules or wires."));
        }
        let mut ids = HashSet::new();
        for node in &mut self.nodes {
            if !ids.insert(node.id) {
                return Err(GraphError("Two modules have the same number."));
            }
            fix(&mut node.x, -20_000.0, 20_000.0);
            fix(&mut node.y, -20_000.0, 20_000.0);
            node.module.clamp();
        }
        let outputs = self
            .nodes
            .iter()
            .filter(|n| matches!(n.module, Module::Output { .. }));
        if outputs.count() != 1 {
            return Err(GraphError("A graph needs exactly one output."));
        }
        let mut seen = HashSet::new();
        for wire in &mut self.wires {
            let find = |id| self.nodes.iter().find(|n| n.id == id).map(|n| &n.module);
            let (Some(from), Some(to)) = (find(wire.from), find(wire.to)) else {
                return Err(GraphError("A wire leads nowhere."));
            };
            let fits = to.accepts().contains(&wire.port)
                && !matches!(from, Module::Output { .. })
                && !(from.is_motion() && wire.port == Port::In);
            if !fits || !seen.insert((wire.from, wire.to, wire.port)) {
                return Err(GraphError("Those two modules cannot be joined that way."));
            }
            let limit = match wire.port {
                Port::In | Port::Level => 1.0,
                Port::Pitch => 96.0,
                Port::Cutoff => 12.0,
                Port::Amount => 20.0,
            };
            fix(&mut wire.amount, -limit, limit);
        }
        self.order()?;
        Ok(self)
    }

    /// Positions in `nodes`, each after everything that feeds it.
    pub(crate) fn order(&self) -> Result<Vec<usize>, GraphError> {
        let at: HashMap<u32, usize> = self
            .nodes
            .iter()
            .enumerate()
            .map(|(i, n)| (n.id, i))
            .collect();
        let mut waiting = vec![0; self.nodes.len()];
        for wire in &self.wires {
            waiting[at[&wire.to]] += 1;
        }
        let mut order: Vec<usize> = (0..waiting.len()).filter(|&i| waiting[i] == 0).collect();
        let mut next = 0;
        while let Some(&i) = order.get(next) {
            next += 1;
            for wire in self.wires.iter().filter(|w| w.from == self.nodes[i].id) {
                let to = at[&wire.to];
                waiting[to] -= 1;
                if waiting[to] == 0 {
                    order.push(to);
                }
            }
        }
        if order.len() == self.nodes.len() {
            Ok(order)
        } else {
            Err(GraphError("That wire would feed a module into itself."))
        }
    }

    /// Library sounds the graph plays.
    pub fn sample_ids(&self) -> impl Iterator<Item = &str> {
        self.nodes.iter().filter_map(|n| match &n.module {
            Module::Sample { asset_id, .. } => Some(asset_id.as_str()),
            _ => None,
        })
    }

    /// Everything with a pitch moved together, which keeps the character.
    pub(crate) fn transposed(mut self, semitones: f64) -> Self {
        let ratio = libm::pow(2.0, semitones / 12.0);
        for node in &mut self.nodes {
            match &mut node.module {
                Module::Oscillator { freq, .. }
                | Module::Ring { freq, .. }
                | Module::Comb { freq, .. }
                | Module::Filter { cutoff: freq, .. } => *freq *= ratio,
                Module::Sample { pitch, .. } => *pitch += semitones,
                _ => {}
            }
            node.module.clamp();
        }
        self
    }

    /// A relative of this graph. Variation 0 is the graph itself; `randomness`
    /// (0 to 100) sets how far the others stray.
    pub fn varied(mut self, seed: u64, variation: u32, randomness: f64) -> Self {
        let strength = randomness.clamp(0.0, 100.0) / 100.0;
        if variation == 0 || strength == 0.0 {
            return self;
        }
        let stream = |part: u64| Random::new(derive_seed(&[seed, u64::from(variation), part, 2]));
        // Shared, so that oscillators stay in tune with each other.
        let shift = libm::pow(2.0, stream(u64::MAX).bipolar() * strength * 5.0 / 12.0);
        for node in &mut self.nodes {
            let mut random = stream(u64::from(node.id));
            let mut near = |amount: f64| libm::pow(2.0, amount * strength * random.bipolar());
            match &mut node.module {
                Module::Oscillator {
                    freq,
                    morph,
                    detune,
                    ..
                } => {
                    *freq *= shift * near(0.05);
                    *morph += near(0.5) - 1.0;
                    *detune *= near(1.0);
                }
                Module::Sample { pitch, .. } => *pitch += 12.0 * libm::log2(shift * near(0.2)),
                Module::Filter { cutoff, q, .. } => {
                    *cutoff *= near(1.5);
                    *q *= near(0.5);
                }
                Module::Drive { amount, .. } => *amount *= near(1.0),
                Module::Ring { freq, .. } | Module::Comb { freq, .. } => *freq *= near(1.0),
                Module::Level { gain, .. } => *gain *= near(0.5),
                Module::Echo { time, feedback, .. } => {
                    *time *= near(0.7);
                    *feedback *= near(0.4);
                }
                Module::Room { size, .. } => *size *= near(0.5),
                Module::Chorus { rate, .. } | Module::Lfo { rate, .. } => *rate *= near(1.0),
                Module::Curve { points } => {
                    let last = points.len().saturating_sub(1);
                    for (i, [t, v]) in points.iter_mut().enumerate() {
                        // The ends stay, so nothing is cut short or clicks.
                        if i > 0 && i < last {
                            *t *= near(0.6);
                            *v *= near(0.4);
                        }
                    }
                    for i in 1..=last {
                        points[i][0] = points[i][0].max(points[i - 1][0]);
                    }
                }
                Module::Noise { .. } | Module::Output { .. } => {}
            }
            node.module.clamp();
        }
        self
    }

    /// A single tone with a volume curve: where a sound from scratch begins.
    pub fn blank() -> Self {
        let mut build = Builder::default();
        let tone = build.add(0.0, 0.0, oscillator(Wave::Saw, 220.0));
        let level = build.add(
            1.0,
            0.0,
            Module::Level {
                gain: 0.5,
                pan: 0.0,
            },
        );
        let points = vec![[0.0, 0.0], [0.03, 1.0], [0.3, 0.6], [1.0, 0.0]];
        let curve = build.add(1.0, 1.0, Module::Curve { points });
        let output = build.add(2.0, 0.0, output(1.0, 0.0));
        build.join(tone, level, Port::In, 1.0);
        build.join(curve, level, Port::Level, 1.0);
        build.join(level, output, Port::In, 1.0);
        build.graph
    }

    /// The same sound as `layers`, near enough that the ear cannot tell. It is
    /// not identical: noise uses other random streams, and release tails become
    /// short straight lines.
    pub fn from_layers(layers: &[Layer], master: &Master, secs: f64) -> Self {
        let mut build = Builder::default();
        let mut ends = Vec::new();
        let mut row = 0.0;
        for layer in layers {
            let layer = layer.clone().clamped();
            let (end, rows) = build.layer(&layer, secs, row);
            ends.push(end);
            row += rows;
        }
        let right = build.graph.nodes.iter().map(|n| n.x).fold(0.0, f64::max) / COLUMN + 1.0;
        let output = build.add(
            right,
            ((row - 1.0) / 2.0).max(0.0),
            output(master.gain, master.drive),
        );
        for end in ends {
            build.join(end, output, Port::In, 1.0);
        }
        build.graph
    }
}

const COLUMN: f64 = 208.0;
const ROW: f64 = 132.0;

pub fn oscillator(wave: Wave, freq: f64) -> Module {
    Module::Oscillator {
        wave,
        into: Wave::Sine,
        morph: 0.0,
        freq,
        voices: 1,
        detune: 0.0,
        width: 0.0,
        drift: 0.0,
        table: Vec::new(),
    }
}

pub fn output(gain: f64, drive: f64) -> Module {
    Module::Output {
        gain,
        drive,
        start: 0.0,
        end: 1.0,
        fade_in: 0.0,
        fade_out: 0.0,
        blend: 0.0,
        reverse: false,
    }
}

struct Builder {
    graph: Graph,
}

impl Default for Builder {
    fn default() -> Self {
        Self {
            graph: Graph {
                nodes: Vec::new(),
                wires: Vec::new(),
            },
        }
    }
}

impl Builder {
    fn add(&mut self, column: f64, row: f64, module: Module) -> u32 {
        let id = self.graph.nodes.len() as u32 + 1;
        self.graph.nodes.push(Node {
            id,
            x: column * COLUMN,
            y: row * ROW,
            module,
        });
        id
    }

    fn join(&mut self, from: u32, to: u32, port: Port, amount: f64) {
        self.graph.wires.push(Wire {
            from,
            to,
            port,
            amount,
        });
    }

    /// One layer as a chain with its movement underneath. Returns the last
    /// module and how many rows it took.
    fn layer(&mut self, layer: &Layer, secs: f64, row: f64) -> (u32, f64) {
        let noise = |colour| Module::Noise { colour };
        let (source, pitched) = match layer.source {
            Source::Sine => (oscillator(Wave::Sine, layer.freq), true),
            Source::Triangle => (oscillator(Wave::Triangle, layer.freq), true),
            Source::Square => (oscillator(Wave::Square, layer.freq), true),
            Source::Saw => (oscillator(Wave::Saw, layer.freq), true),
            Source::White => (noise(NoiseKind::White), false),
            Source::Pink => (noise(NoiseKind::Pink), false),
            Source::Brown => (noise(NoiseKind::Brown), false),
        };
        let mut column = 0.0;
        let mut under = 0.0;
        let source = self.add(column, row, source);
        let mut end = source;
        let lfo = layer.lfo.as_ref().map(|lfo| {
            let shape = LfoShape::Sine;
            (
                lfo,
                Module::Lfo {
                    shape,
                    rate: lfo.rate,
                },
            )
        });
        let mut lfo_id = None;
        // A curve or wobble for `to`, in the next free place of the row below.
        if pitched {
            if let Some((points, depth)) = scaled(&layer.pitch, layer) {
                let curve = self.add(under, row + 1.0, Module::Curve { points });
                self.join(curve, source, Port::Pitch, depth);
                under += 1.0;
            }
            if let Some((lfo, module)) = &lfo
                && lfo.pitch != 0.0
            {
                let id = self.add(under, row + 1.0, module.clone());
                self.join(id, source, Port::Pitch, lfo.pitch);
                lfo_id = Some(id);
                under += 1.0;
            }
        }
        if let Some(filter) = &layer.filter {
            column += 1.0;
            let module = Module::Filter {
                kind: filter.kind,
                cutoff: filter.cutoff,
                q: filter.q,
            };
            let id = self.add(column, row, module);
            self.join(end, id, Port::In, 1.0);
            end = id;
            if let Some((points, depth)) = scaled(&filter.sweep, layer) {
                under = f64::max(under, column);
                let curve = self.add(under, row + 1.0, Module::Curve { points });
                self.join(curve, id, Port::Cutoff, depth);
                under += 1.0;
            }
        }
        column += 1.0;
        let gain = if layer.drive.is_some() {
            1.0
        } else {
            layer.gain
        };
        let level = self.add(
            column,
            row,
            Module::Level {
                gain,
                pan: layer.pan,
            },
        );
        self.join(end, level, Port::In, 1.0);
        end = level;
        under = f64::max(under, column);
        let points = volume(layer, secs);
        let curve = self.add(under, row + 1.0, Module::Curve { points });
        self.join(curve, level, Port::Level, 1.0);
        under += 1.0;
        if layer.repeat > 0.0 {
            let shape = LfoShape::Pulse;
            let module = Module::Lfo {
                shape,
                rate: layer.repeat,
            };
            let id = self.add(under, row + 1.0, module);
            self.join(id, level, Port::Level, 1.0);
            under += 1.0;
        }
        if let Some((lfo, module)) = lfo
            && lfo.amp > 0.0
        {
            let id = lfo_id.unwrap_or_else(|| self.add(under, row + 1.0, module));
            // Negative: the wobble starts by pulling the level down.
            self.join(id, level, Port::Level, -lfo.amp);
        }
        if let Some(drive) = &layer.drive {
            column += 1.0;
            let kind = match drive.kind {
                DriveKind::Soft => Shaper::Soft,
                DriveKind::Hard => Shaper::Hard,
                DriveKind::Crush => Shaper::Crush,
            };
            let module = Module::Drive {
                kind,
                amount: drive.amount,
                mix: 1.0,
                level: layer.gain,
            };
            let id = self.add(column, row, module);
            self.join(end, id, Port::In, 1.0);
            end = id;
        }
        (end, 2.2)
    }
}

/// Layer-relative points as sound-relative ones between -1 and 1, and what to
/// multiply them by. `None` if they do nothing.
fn scaled(points: &[[f64; 2]], layer: &Layer) -> Option<(Vec<[f64; 2]>, f64)> {
    let depth = points.iter().fold(0.0, |m: f64, p| m.max(p[1].abs()));
    (depth > 0.0).then(|| {
        let place = |t: f64| (layer.delay + t * layer.length).min(1.0);
        let points = points.iter().map(|p| [place(p[0]), p[1] / depth]);
        (points.collect(), depth)
    })
}

/// The layer's envelope as a volume curve over the whole sound.
fn volume(layer: &Layer, secs: f64) -> Vec<[f64; 2]> {
    let length = layer.length.min(1.0 - layer.delay).max(0.0);
    let [attack, decay, sustain, release] = layer.env;
    let edge = (EDGE_SECS / (secs * length).max(EDGE_SECS)).min(0.25);
    // A softened attack takes its time from the decay, which still ends where
    // it did.
    let (attack, decay) = (
        attack.max(edge),
        (decay - (edge - attack).max(0.0)).max(0.0),
    );
    let release = release.max(edge);
    let mut times = vec![0.0, attack, attack + decay];
    // The tail is a square law; a few straight lines come close.
    times.extend([1.0, 0.75, 0.5, 0.33, 0.2, 0.1, 0.0].map(|left| 1.0 - left * release));
    times.retain(|t| (0.0..=1.0).contains(t));
    times.sort_by(f64::total_cmp);
    times.dedup_by(|a, b| *a - *b < 0.002 && *b > 0.0 && *a < 1.0);
    times
        .into_iter()
        .map(|t| {
            let level = crate::render::envelope([attack, decay, sustain, release], t);
            [(layer.delay + t * length).min(1.0), level]
        })
        .collect()
}
