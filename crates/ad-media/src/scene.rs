//! Soundscapes: writing one from a mood, rendering it, and turning it into
//! ordinary tracks. Rule-based and seeded, like [`crate::compose`].

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use ad_core::{
    AppError, Chord, ChordKind, ClipSource, ErrorCode, Instrument, Mood, Note, Part, Pattern,
    Result, Role, Scale, Scene, SceneLayer, SceneRequest, Song, SongClip, Track,
};
use ad_dsp::dsp::{self, Random, Response, Svf, derive_seed};
use ad_dsp::{Room, SynthPatch, Voiced, part_effects, play_note, synth_presets};

use crate::compose::{chords, harmony_scale, pick, unit, unused};
use crate::{Audio, RATE};

const BAR: u32 = 16;
/// Seconds left for the last notes to ring when the piece does not loop.
const RING_SECS: f64 = 6.0;
/// How often the journey is looked at.
const BLOCK: usize = 64;
/// Where rounding off starts, and what is never passed.
const KNEE: f32 = 0.65;
const PEAK: f32 = 0.89;

// ---- Writing -------------------------------------------------------------

struct Flavour {
    tempo: (f64, f64),
    scale: Scale,
    kinds: &'static [ChordKind],
    chord_bars: u8,
    space: f64,
    /// Heights of the journey, evenly spaced.
    journey: &'static [f64],
    /// For drone, chords, pulse, arp, sparkle: on, density, joins, x, y.
    layers: [(bool, f64, f64, f64, f64); 5],
}

fn flavour(mood: Mood) -> Flavour {
    use ChordKind::{Ninth, Seventh, Sus, Triad};
    match mood {
        Mood::Calm => Flavour {
            tempo: (60.0, 74.0),
            scale: Scale::Major,
            kinds: &[Seventh, Ninth, Triad, Seventh],
            chord_bars: 2,
            space: 0.6,
            journey: &[0.35, 0.55, 0.65, 0.5, 0.35],
            layers: [
                (true, 0.4, 0.0, 0.2, 0.3),
                (true, 0.5, 0.0, 0.35, 0.4),
                (false, 0.2, 0.5, 0.2, 0.2),
                (true, 0.3, 0.45, 0.4, 0.4),
                (true, 0.3, 0.5, 0.6, 0.6),
            ],
        },
        Mood::Tense => Flavour {
            tempo: (84.0, 104.0),
            scale: Scale::Minor,
            kinds: &[Triad, Sus, Triad, Seventh],
            chord_bars: 2,
            space: 0.4,
            journey: &[0.3, 0.45, 0.6, 0.8, 1.0, 0.4],
            layers: [
                (true, 0.8, 0.0, 0.3, 0.9),
                (true, 0.4, 0.3, 0.3, 0.7),
                (true, 0.6, 0.35, 0.5, 0.5),
                (true, 0.6, 0.6, 0.5, 0.5),
                (false, 0.3, 0.7, 0.7, 0.8),
            ],
        },
        Mood::Heroic => Flavour {
            tempo: (92.0, 116.0),
            scale: Scale::Mixolydian,
            kinds: &[Triad, Triad, Sus, Triad],
            chord_bars: 2,
            space: 0.45,
            journey: &[0.4, 0.55, 0.75, 0.9, 1.0, 0.7],
            layers: [
                (true, 0.4, 0.0, 0.4, 0.3),
                (true, 0.8, 0.0, 0.75, 0.5),
                (true, 0.6, 0.45, 0.6, 0.4),
                (true, 0.6, 0.65, 0.7, 0.4),
                (true, 0.3, 0.8, 0.7, 0.5),
            ],
        },
        Mood::Mysterious => Flavour {
            tempo: (56.0, 72.0),
            scale: Scale::Dorian,
            kinds: &[Ninth, Sus, Seventh, Ninth],
            chord_bars: 4,
            space: 0.75,
            journey: &[0.2, 0.5, 0.35, 0.65, 0.25],
            layers: [
                (true, 0.6, 0.0, 0.15, 0.8),
                (true, 0.4, 0.2, 0.25, 0.8),
                (false, 0.2, 0.5, 0.2, 0.5),
                (false, 0.3, 0.5, 0.3, 0.7),
                (true, 0.35, 0.3, 0.5, 0.9),
            ],
        },
        Mood::Upbeat => Flavour {
            tempo: (104.0, 124.0),
            scale: Scale::Major,
            kinds: &[Triad, Seventh, Triad, Sus],
            chord_bars: 1,
            space: 0.35,
            journey: &[0.5, 0.7, 0.85, 0.7, 0.95, 0.6],
            layers: [
                (false, 0.3, 0.0, 0.4, 0.3),
                (true, 0.6, 0.0, 0.7, 0.4),
                (true, 0.6, 0.3, 0.6, 0.3),
                (true, 0.8, 0.55, 0.7, 0.3),
                (true, 0.4, 0.75, 0.8, 0.4),
            ],
        },
        Mood::Melancholy => Flavour {
            tempo: (58.0, 72.0),
            scale: Scale::Minor,
            kinds: &[Seventh, Triad, Ninth, Seventh],
            chord_bars: 2,
            space: 0.65,
            journey: &[0.3, 0.45, 0.7, 0.6, 0.3],
            layers: [
                (true, 0.3, 0.0, 0.2, 0.4),
                (true, 0.5, 0.0, 0.25, 0.5),
                (false, 0.3, 0.5, 0.3, 0.3),
                (true, 0.35, 0.4, 0.35, 0.4),
                (true, 0.2, 0.55, 0.45, 0.6),
            ],
        },
    }
}

/// Dark and still, bright and still, dark and moving, bright and moving.
fn corners(role: Role) -> [&'static str; 4] {
    match role {
        Role::Drone => ["Deep bass", "Pad", "Velvet pad", "Night drive"],
        Role::Chords => ["Velvet pad", "Wide saws", "Slow glass", "Night drive"],
        Role::Pulse => ["Deep bass", "Bass", "Night drive", "Wide saws"],
        Role::Arp => ["Echo keys", "Pluck", "Slow glass", "Glide lead"],
        Role::Sparkle => ["Slow glass", "Echo keys", "Glass pad", "Glide lead"],
    }
}

pub fn write_scene(request: SceneRequest) -> Result<Scene> {
    let style = flavour(request.mood);
    let seed = u64::from(request.seed);
    let mut random = Random::new(derive_seed(&[seed, 20]));
    let mut near = |v: f64, by: f64| (v + by * random.bipolar()).clamp(0.0, 1.0);
    let journey: Vec<[f64; 2]> = style
        .journey
        .iter()
        .enumerate()
        .map(|(i, v)| [i as f64 / (style.journey.len() - 1) as f64, near(*v, 0.08)])
        .collect();
    let layers = Role::ALL
        .into_iter()
        .zip(style.layers)
        .map(|(role, (on, density, joins, x, y))| SceneLayer {
            role,
            on,
            level: 0.7,
            x: near(x, 0.12),
            y: near(y, 0.12),
            corners: corners(role).map(String::from),
            density: near(density, 0.1),
            joins,
            seed: derive_seed(&[seed, 21, role as u64]) as u32,
        })
        .collect();
    let (slow, fast) = style.tempo;
    let mut random = Random::new(derive_seed(&[seed, 22]));
    let tempo = (slow + (fast - slow) * unit(&mut random)).round();
    let chords = new_chords(request.mood, request.seed);
    // Whole rounds of the chords, so that the piece ends where it should.
    let round = chords.len() as f64 * f64::from(style.chord_bars);
    let secs = if request.secs.is_finite() {
        request.secs.clamp(5.0, 240.0)
    } else {
        60.0
    };
    let round_secs = round * 240.0 / tempo;
    let most = (240.0 / round_secs).floor();
    let rounds = (secs / round_secs).round().clamp(1.0, most.max(1.0));
    Scene {
        mood: request.mood,
        tempo,
        key: request.key,
        scale: style.scale,
        bars: (rounds * round) as u16,
        chord_bars: style.chord_bars,
        chords,
        layers,
        journey,
        space: style.space,
        looped: request.looped,
    }
    .validated()
}

/// A progression of four chords in the spirit of the mood.
pub fn new_chords(mood: Mood, seed: u32) -> Vec<Chord> {
    let kinds = flavour(mood).kinds;
    let mut random = Random::new(derive_seed(&[u64::from(seed), 24]));
    chords(&mut random, 4)
        .into_iter()
        .map(|degree| Chord {
            degree: degree as u8,
            kind: pick(&mut random, kinds),
        })
        .collect()
}

// ---- Chords --------------------------------------------------------------

/// The chord's notes as steps of the scale above its root.
fn tones(kind: ChordKind) -> &'static [usize] {
    match kind {
        ChordKind::Triad => &[0, 2, 4],
        ChordKind::Seventh => &[0, 2, 4, 6],
        // Without the fifth, which only thickens it.
        ChordKind::Ninth => &[0, 2, 6, 8],
        ChordKind::Sus => &[0, 3, 4],
    }
}

/// Four notes for each chord, moving as little as possible from one to the
/// next, also from the last back to the first.
pub fn voicings(scene: &Scene) -> Vec<[u8; 4]> {
    let steps = harmony_scale(scene.scale);
    let mut before = [52_u8, 57, 60, 64];
    let mut out = Vec::new();
    // Twice round: the second time starts from where the first one ended.
    for _ in 0..2 {
        out.clear();
        for chord in &scene.chords {
            let mut classes: Vec<u8> = tones(chord.kind)
                .iter()
                .map(|t| (scene.key + steps[(usize::from(chord.degree) + t) % 7]) % 12)
                .collect();
            classes.sort_unstable();
            let distance = |v: &[u8; 4]| -> u32 {
                v.iter()
                    .zip(before)
                    .map(|(a, b)| u32::from(a.abs_diff(b)))
                    .sum()
            };
            // Every close position with its lowest note between G2 and G3.
            let best = (43..56_u8)
                .filter(|low| classes.contains(&(low % 12)))
                .map(|low| {
                    let mut voices = [low; 4];
                    for i in 1..4 {
                        voices[i] = (voices[i - 1] + 1..)
                            .find(|p| classes.contains(&(p % 12)))
                            .unwrap_or(low);
                    }
                    voices
                })
                // Of equals, the one nearest the middle, so it does not wander off.
                .min_by_key(|v| (distance(v), v[0].abs_diff(50)));
            before = best.unwrap_or(before);
            out.push(before);
        }
    }
    out
}

// ---- Notes ---------------------------------------------------------------

/// A note in sixteenths from the start of the piece.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Event {
    pub step: u32,
    pub length: u32,
    pub pitch: u8,
    pub velocity: f32,
}

/// Sixteenths between repeated notes.
fn pace(density: f64) -> u32 {
    if density < 0.34 {
        4
    } else if density < 0.7 {
        2
    } else {
        1
    }
}

pub fn events(scene: &Scene, layer: &SceneLayer) -> Vec<Event> {
    let total = u32::from(scene.bars) * BAR;
    let slot = u32::from(scene.chord_bars) * BAR;
    let voiced = voicings(scene);
    let steps = harmony_scale(scene.scale);
    let mut random = Random::new(derive_seed(&[u64::from(layer.seed), 23]));
    let mut out = Vec::new();
    let mut add = |step: u32, length: u32, pitch: u8, velocity: f64| {
        if step < total {
            out.push(Event {
                step,
                length,
                pitch,
                velocity: velocity as f32,
            });
        }
    };
    // Each chord with where it starts.
    let slots = || (0..total.div_ceil(slot)).map(|i| (i * slot, i as usize % voiced.len()));
    match layer.role {
        Role::Drone => {
            for start in (0..total).step_by(64) {
                let length = 64.min(total - start) + 4;
                add(start, length, 36 + scene.key, 0.8);
                if layer.density > 0.3 {
                    add(start, length, 43 + scene.key, 0.5);
                }
                if layer.density > 0.7 {
                    add(start, length, 48 + scene.key, 0.4);
                }
            }
        }
        Role::Chords => {
            for (start, i) in slots() {
                for (voice, pitch) in voiced[i].into_iter().enumerate() {
                    if voice != 1 || layer.density >= 0.34 {
                        add(start, slot + 2, pitch, 0.7);
                    }
                }
                if layer.density > 0.7 {
                    add(start, slot + 2, voiced[i][1] + 12, 0.45);
                }
            }
        }
        Role::Pulse => {
            let every = pace(layer.density);
            for (start, i) in slots() {
                let degree = usize::from(scene.chords[i].degree);
                let root = 36 + (scene.key + steps[degree]) % 12;
                for at in (0..slot).step_by(every as usize) {
                    let accent = if at % 8 == 0 { 0.85 } else { 0.6 };
                    add(start + at, every, root, accent);
                }
            }
        }
        Role::Arp => {
            let every = pace(layer.density);
            // One bar of movement, kept for every chord so it is recognised.
            let shape: Vec<Option<usize>> = {
                let climb = pick(&mut random, &[0, 1, 2]);
                (0..(BAR / every) as usize)
                    .map(|n| {
                        let voice = match climb {
                            0 => n % 4,
                            1 => [0, 1, 2, 3, 2, 1][n % 6],
                            _ => (unit(&mut random) * 4.0) as usize % 4,
                        };
                        (n == 0 || unit(&mut random) > 0.15).then_some(voice)
                    })
                    .collect()
            };
            for (start, i) in slots() {
                for at in 0..slot / every {
                    if let Some(voice) = shape[at as usize % shape.len()] {
                        let accent = if at * every % 4 == 0 { 0.75 } else { 0.55 };
                        add(start + at * every, every, voiced[i][voice] + 12, accent);
                    }
                }
            }
        }
        Role::Sparkle => {
            // Eight bars of chances, repeated.
            let chance = 0.04 + 0.3 * layer.density;
            let hits: Vec<Option<(usize, f64)>> = (0..64)
                .map(|_| {
                    let (roll, voice, force) = (
                        unit(&mut random),
                        unit(&mut random) * 4.0,
                        unit(&mut random),
                    );
                    (roll < chance).then_some((voice as usize % 4, 0.35 + 0.4 * force))
                })
                .collect();
            for (n, step) in (0..total).step_by(2).enumerate() {
                if let Some((voice, velocity)) = hits[n % hits.len()] {
                    let chord = voiced[(step / slot) as usize % voiced.len()];
                    add(step, 3, chord[voice] + 24, velocity);
                }
            }
        }
    }
    out
}

// ---- The sound pad -------------------------------------------------------

/// The four corner sounds mixed by where the dot is.
pub fn blend(layer: &SceneLayer) -> SynthPatch {
    let presets = synth_presets();
    let find = |name: &String| {
        presets
            .iter()
            .find(|p| p.name == *name)
            .unwrap_or(&presets[0])
            .patch
            .clone()
    };
    let patches = layer.corners.each_ref().map(find);
    let (x, y) = (layer.x, layer.y);
    let weights = [(1.0 - x) * (1.0 - y), x * (1.0 - y), (1.0 - x) * y, x * y];
    let mix = |value: &dyn Fn(&SynthPatch) -> f64| -> f64 {
        patches.iter().zip(weights).map(|(p, w)| value(p) * w).sum()
    };
    // Times and frequencies are heard as ratios.
    let ratio = |value: &dyn Fn(&SynthPatch) -> f64| -> f64 {
        libm::exp(mix(&|p| libm::log(value(p).max(1e-4))))
    };
    // How much of each wave there is, counting what the corners morph into.
    let mut waves: Vec<(ad_dsp::Source, f64)> = Vec::new();
    for (patch, weight) in patches.iter().zip(weights) {
        for (wave, share) in [(patch.wave, 1.0 - patch.morph), (patch.into, patch.morph)] {
            match waves.iter_mut().find(|(w, _)| *w == wave) {
                Some((_, sum)) => *sum += share * weight,
                None => waves.push((wave, share * weight)),
            }
        }
    }
    waves.sort_by(|a, b| b.1.total_cmp(&a.1));
    let (wave, most) = waves[0];
    let (into, next) = waves.get(1).copied().unwrap_or((wave, 0.0));
    SynthPatch {
        wave,
        into,
        morph: next / (most + next).max(1e-9),
        detune: mix(&|p| p.detune),
        sub: mix(&|p| p.sub),
        attack: ratio(&|p| p.attack),
        decay: ratio(&|p| p.decay),
        sustain: mix(&|p| p.sustain),
        release: ratio(&|p| p.release),
        // The pad means what it says whatever sounds are on its corners.
        cutoff: ratio(&|p| p.cutoff) * libm::exp2(1.6 * (x - 0.5)),
        resonance: ratio(&|p| p.resonance),
        sweep: mix(&|p| p.sweep),
        drive: mix(&|p| p.drive),
        gain: mix(&|p| p.gain),
        voices: mix(&|p| f64::from(p.voices)).round() as u8,
        width: mix(&|p| p.width),
        drift: mix(&|p| p.drift) + 6.0 * y,
        motion: mix(&|p| p.motion) + 0.4 * y,
        glide: mix(&|p| p.glide),
        chorus: mix(&|p| p.chorus),
        echo: mix(&|p| p.echo),
        reverb: mix(&|p| p.reverb),
    }
    .clamped()
}

// ---- The journey ---------------------------------------------------------

/// How loud a layer is at a height of the journey.
pub fn presence(layer: &SceneLayer, height: f64) -> f64 {
    let there = if layer.joins <= 0.0 {
        1.0
    } else {
        let t = ((height - layer.joins) / 0.16 + 0.5).clamp(0.0, 1.0);
        t * t * (3.0 - 2.0 * t)
    };
    there * layer.level * (0.5 + 0.5 * height)
}

/// Where the filter over everything sits, in Hz.
fn opening(height: f64) -> f64 {
    450.0 * libm::exp2(5.4 * height)
}

// ---- Rendering -----------------------------------------------------------

/// Notes already rendered, so that a change only costs what it changes.
#[derive(Default)]
pub struct NoteCache(HashMap<String, Arc<Voiced>>);

/// Do `work` for each item on the cores that can be spared.
fn side_by_side<T: Sync, R: Send>(items: &[T], work: impl Fn(&T) -> R + Sync) -> Vec<R> {
    let cores = std::thread::available_parallelism().map_or(1, |n| n.get());
    let threads = cores.saturating_sub(2).clamp(1, items.len().max(1));
    let next = std::sync::atomic::AtomicUsize::new(0);
    let mut done: Vec<(usize, R)> = std::thread::scope(|scope| {
        let jobs: Vec<_> = (0..threads)
            .map(|_| {
                scope.spawn(|| {
                    let mut out = Vec::new();
                    loop {
                        let i = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                        let Some(item) = items.get(i) else { break out };
                        out.push((i, work(item)));
                    }
                })
            })
            .collect();
        jobs.into_iter()
            .flat_map(|j| j.join().unwrap_or_else(|p| std::panic::resume_unwind(p)))
            .collect()
    });
    done.sort_by_key(|(i, _)| *i);
    done.into_iter().map(|(_, r)| r).collect()
}

struct Ready {
    at: usize,
    velocity: f32,
    sound: String,
}

struct Job {
    key: String,
    layer: usize,
    pitch: u8,
    before: Option<u8>,
    gate: usize,
}

/// The whole piece in stereo.
pub fn render_scene(scene: &Scene, cache: &mut NoteCache) -> Audio {
    let rate = f64::from(RATE);
    let step = scene.frames_per_bar() / f64::from(BAR);
    let body = (step * f64::from(u32::from(scene.bars) * BAR)).round() as usize;
    let length = if scene.looped {
        body
    } else {
        body + (RING_SECS * rate) as usize
    };
    let heights: Vec<f64> = (0..=length / BLOCK)
        .map(|b| dsp::curve(&scene.journey, ((b * BLOCK) as f64 / body as f64).min(1.0)))
        .collect();
    let layers: Vec<(&SceneLayer, SynthPatch)> = scene
        .layers
        .iter()
        .filter(|l| l.on && l.level > 0.0)
        .map(|l| (l, blend(l)))
        .collect();

    let mut jobs: Vec<Job> = Vec::new();
    let mut wanted = HashSet::new();
    let mut plans: Vec<Vec<Ready>> = Vec::new();
    for (index, (layer, patch)) in layers.iter().enumerate() {
        let patch_key = serde_json::to_string(patch).unwrap_or_default();
        let notes = events(scene, layer);
        // Only single lines glide; chords would smear.
        let line = patch.glide > 0.0 && matches!(layer.role, Role::Pulse | Role::Arp);
        let mut before = line.then(|| notes.last().map(|n| n.pitch)).flatten();
        let mut plan = Vec::with_capacity(notes.len());
        for note in notes {
            let gate = (f64::from(note.length) * step).round() as usize;
            let key = format!("{patch_key} {} {before:?} {gate}", note.pitch);
            if wanted.insert(key.clone()) && !cache.0.contains_key(&key) {
                jobs.push(Job {
                    key: key.clone(),
                    layer: index,
                    pitch: note.pitch,
                    before,
                    gate,
                });
            }
            plan.push(Ready {
                at: (f64::from(note.step) * step).round() as usize,
                velocity: note.velocity,
                sound: key,
            });
            before = line.then_some(note.pitch);
        }
        plans.push(plan);
    }
    cache.0.retain(|key, _| wanted.contains(key));
    let made = side_by_side(&jobs, |job| {
        Arc::new(play_note(
            &layers[job.layer].1,
            job.pitch,
            job.before,
            job.gate,
            1.0,
        ))
    });
    for (job, sound) in jobs.into_iter().zip(made) {
        cache.0.insert(job.key, sound);
    }

    let numbered: Vec<usize> = (0..layers.len()).collect();
    let buses = side_by_side(&numbered, |&index| {
        let (layer, patch) = &layers[index];
        let mut bus = vec![[0.0_f32; 2]; length];
        for note in &plans[index] {
            let Some(sound) = cache.0.get(&note.sound) else {
                continue;
            };
            let channels = usize::from(sound.channels);
            for (i, frame) in sound.samples.chunks_exact(channels).enumerate() {
                let mut at = note.at + i;
                if at >= length {
                    if !scene.looped {
                        break;
                    }
                    at %= length;
                }
                bus[at][0] += frame[0] * note.velocity;
                bus[at][1] += frame[channels - 1] * note.velocity;
            }
        }
        // Reverb is shared, further down.
        let dry = SynthPatch {
            reverb: 0.0,
            ..patch.clone()
        };
        if dry.has_effects() {
            part_effects(&dry, &mut bus, step * 4.0, scene.looped);
        }
        for (b, block) in bus.chunks_mut(BLOCK).enumerate() {
            let (from, to) = (
                presence(layer, heights[b]),
                presence(layer, heights[(b + 1).min(heights.len() - 1)]),
            );
            let count = block.len() as f64;
            for (i, frame) in block.iter_mut().enumerate() {
                let gain = (from + (to - from) * i as f64 / count) as f32;
                frame[0] *= gain;
                frame[1] *= gain;
            }
        }
        bus
    });

    // What goes to the reverb, and everything together.
    let sends: Vec<f32> = layers
        .iter()
        .map(|(_, p)| (0.35 + 0.65 * p.reverb) as f32)
        .collect();
    let mut room = Room::new(rate);
    let mut filters = [Svf::default(), Svf::default()];
    let mut samples = vec![0.0_f32; length * 2];
    let warm = if scene.looped {
        (8.0 * rate) as usize
    } else {
        0
    };
    let mut frame_at = |at: usize, out: Option<&mut [f32; 2]>| {
        let height = heights[at / BLOCK];
        let (mut dry, mut send) = ([0.0_f32; 2], [0.0_f32; 2]);
        for (bus, by) in buses.iter().zip(&sends) {
            for side in 0..2 {
                dry[side] += bus[at][side];
                send[side] += bus[at][side] * by;
            }
        }
        let cutoff = opening(height);
        let filter =
            |f: &mut Svf, x: f32| f.process(f64::from(x), cutoff, 0.7, rate, Response::Low);
        let clean = [
            filter(&mut filters[0], dry[0]),
            filter(&mut filters[1], dry[1]),
        ];
        let fed = send.map(f64::from);
        let both = room.process(fed, 0.88, 0.5, 1.0);
        let amount = scene.space * (0.35 + 0.65 * height);
        if let Some(out) = out {
            for side in 0..2 {
                // Take the part of the input the room lets through back out.
                let wet = both[side] - 0.4 * fed[side];
                out[side] = (0.9 * (clean[side] * (1.0 - 0.3 * amount) + wet * amount)) as f32;
            }
        }
    };
    // Around the end once first, so the start hears what rings over it.
    for i in 0..warm {
        frame_at((length * (1 + warm / length) - warm + i) % length, None);
    }
    for (at, out) in samples.as_chunks_mut::<2>().0.iter_mut().enumerate() {
        frame_at(at, Some(out));
    }
    if !scene.looped {
        let edge = (0.005 * rate) as usize;
        let fade = (2.5 * rate) as usize;
        for (i, frame) in samples.as_chunks_mut::<2>().0.iter_mut().enumerate() {
            let away = ((length - 1 - i) as f32 / fade as f32).min(1.0);
            let gain = (i as f32 / edge as f32).min(1.0) * away * away;
            frame[0] *= gain;
            frame[1] *= gain;
        }
    }
    // Round off the loudest moments. Turning the whole piece down instead
    // would undo the journey.
    for s in &mut samples {
        let over = s.abs() - KNEE;
        if over > 0.0 {
            let room = PEAK - KNEE;
            *s = s.signum() * (KNEE + room * libm::tanhf(over / room));
        }
    }
    Audio {
        channels: 2,
        rate: RATE,
        samples,
    }
}

// ---- To the Music Studio -------------------------------------------------

fn colour(role: Role) -> &'static str {
    match role {
        Role::Drone => "#7be495",
        Role::Chords => "#b6a2ff",
        Role::Pulse => "#ff8a5c",
        Role::Arp => "#5fd4ff",
        Role::Sparkle => "#ffd84d",
    }
}

/// The soundscape as patterns on new tracks after what is already there. The
/// journey becomes a loudness and a filter setting for every four bars.
///
/// Patterns play at the arrangement's tempo. If that is about two or four times
/// the soundscape's, notes are spread out to match; otherwise it plays at the
/// arrangement's speed.
pub fn add_scene(song: &Song, scene: &Scene) -> Result<Song> {
    let mut song = song.clone();
    if song.frames() == 0 {
        song.tempo = scene.tempo;
        song.beats_per_bar = 4;
        song.key = scene.key;
        song.scale = scene.scale;
    } else if song.beats_per_bar != 4 {
        return Err(AppError::new(
            ErrorCode::InvalidInput,
            "Soundscapes are in 4/4, and this arrangement is not.",
        ));
    }
    let ratio = song.tempo / scene.tempo;
    let spread: u32 = match ratio {
        r if r >= 2.83 => 4,
        r if r >= 1.42 => 2,
        _ => 1,
    };
    let total = u32::from(scene.bars) * spread;
    let bar = 48_000.0 * 240.0 / song.tempo;
    let first = (f64::from(song.frames()) / bar - 0.001).ceil().max(0.0) as u32;
    let frame = |bars: u32| (f64::from(bars) * bar).round() as u32;
    for layer in scene.layers.iter().filter(|l| l.on && l.level > 0.0) {
        let patch = blend(layer);
        // A note can last four bars at most, so longer ones are played again.
        let notes: Vec<Event> = events(scene, layer)
            .into_iter()
            .flat_map(|n| {
                let (step, length) = (n.step * spread, n.length * spread);
                // The little overlap a held note has is not worth a second one.
                let pieces = length.saturating_sub(8).div_ceil(64).max(1);
                (0..pieces).map(move |i| Event {
                    step: step + i * 64,
                    length: (length - i * 64).min(64),
                    ..n
                })
            })
            .filter(|n| n.step < total * BAR)
            .collect();
        let name = layer.role.name();
        let mut clips: Vec<SongClip> = Vec::new();
        let mut made: Vec<Pattern> = Vec::new();
        for start in (0..total).step_by(4) {
            let bars = (total - start).min(4);
            let middle = (f64::from(start) + f64::from(bars) / 2.0) / f64::from(total);
            let height = dsp::curve(&scene.journey, middle);
            let gain = presence(layer, height);
            if gain < 0.02 {
                continue;
            }
            // A few steps of brightness, so that sections can share patterns.
            let bright = opening((height * 4.0).round() / 4.0);
            let part = Part {
                name: name.into(),
                instrument: Instrument::Synth {
                    patch: SynthPatch {
                        cutoff: patch.cutoff.min(bright),
                        ..patch.clone()
                    },
                },
                notes: notes
                    .iter()
                    .filter(|n| (start * BAR..(start + bars) * BAR).contains(&n.step))
                    .map(|n| Note {
                        step: (n.step - start * BAR) as u16,
                        length: n.length as u16,
                        pitch: n.pitch,
                        velocity: n.velocity,
                        chance: None,
                        roll: None,
                    })
                    .collect(),
                locked: false,
            };
            if part.notes.is_empty() {
                continue;
            }
            let same = made
                .iter()
                .find(|p| u32::from(p.bars) == bars && p.parts[0] == part);
            let id = match same {
                Some(pattern) => pattern.id.clone(),
                None => {
                    let taken = |id: &str| song.patterns.iter().chain(&made).any(|p| p.id == id);
                    let id = unused(&format!("scene-{}", name.to_lowercase()), taken);
                    made.push(Pattern {
                        id: id.clone(),
                        name: format!("{name} {}", made.len() + 1),
                        bars: bars as u8,
                        swing: 0.0,
                        seed: None,
                        parts: vec![part],
                    });
                    id
                }
            };
            let at = frame(first + start);
            clips.push(SongClip {
                id: format!("{id}-clip-{}", first + start),
                source: ClipSource::Pattern { id },
                start: at,
                source_in: 0,
                length: frame(first + start + bars) - at,
                gain_db: (20.0 * gain.log10()) as f32,
                fade_in: 0,
                fade_out: 0,
            });
        }
        song.patterns.append(&mut made);
        let taken = |id: &str| song.tracks.iter().any(|t| t.id == id);
        song.tracks.push(Track {
            id: unused(&format!("scene-{}", name.to_lowercase()), taken),
            name: name.into(),
            color: colour(layer.role).into(),
            gain_db: 0.0,
            pan: 0.0,
            mute: false,
            solo: false,
            clips,
        });
    }
    song.loop_region = Some((frame(first), frame(first + total)));
    song.validated()
}
