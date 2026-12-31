//! Renders patterns and mixes the arrangement. Playback plays this buffer and
//! export writes it, so what you hear is what you get.

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};

use ad_core::{ClipSource, Instrument, Note, Part, Pattern, STEPS_PER_BEAT, Song, SongClip};
use ad_dsp::{Voiced, loop_effects, play_note, render_drum};

use crate::{Audio, RATE, convert_channels};

/// Sounds the song refers to, by asset id, already at 48 kHz.
pub type Sounds = HashMap<String, Arc<Audio>>;

/// Headroom, so a few drums at once do not clip.
const DRUM_LEVEL: f32 = 0.6;

fn frames_per_step(tempo: f64) -> f64 {
    f64::from(RATE) * 60.0 / tempo / f64::from(STEPS_PER_BEAT)
}

pub fn pattern_frames(pattern: &Pattern, tempo: f64, beats_per_bar: u8) -> usize {
    (f64::from(pattern.steps(beats_per_bar)) * frames_per_step(tempo)).round() as usize
}

/// Add a sound at a frame. Tails that run past the end wrap to the start, and
/// a sound longer than the pattern is cut at one pass.
fn add(out: &mut [[f32; 2]], at: usize, sound: &[f32], channels: u16, gain: f32) {
    let (length, channels) = (out.len(), usize::from(channels));
    for (i, frame) in sound.chunks_exact(channels).take(length).enumerate() {
        let slot = &mut out[(at + i) % length];
        slot[0] += frame[0] * gain;
        slot[1] += frame[channels - 1] * gain;
    }
}

/// One pass of a pattern, made to loop without a seam. Stereo only if one of
/// its instruments is.
pub fn render_pattern(pattern: &Pattern, tempo: f64, beats_per_bar: u8, sounds: &Sounds) -> Audio {
    render_pattern_with(pattern, tempo, beats_per_bar, sounds, &PartCache::default())
}

/// `render_pattern`, synthesising only the parts `cache` does not hold.
pub fn render_pattern_with(
    pattern: &Pattern,
    tempo: f64,
    beats_per_bar: u8,
    sounds: &Sounds,
    cache: &PartCache,
) -> Audio {
    let parts = cache.parts(&[pattern], tempo, beats_per_bar, sounds);
    let length = pattern_frames(pattern, tempo, beats_per_bar);
    assemble(length, parts.first().map_or(&[], Vec::as_slice))
}

/// The parts of a pattern added together.
fn assemble(length: usize, parts: &[Arc<Audio>]) -> Audio {
    let mut out = vec![[0.0_f32; 2]; length];
    let mut stereo = false;
    for part in parts {
        stereo |= part.channels > 1;
        add(&mut out, 0, &part.samples, part.channels, 1.0);
    }
    audio_of(out, stereo)
}

fn audio_of(frames: Vec<[f32; 2]>, stereo: bool) -> Audio {
    Audio {
        channels: 1 + u16::from(stereo),
        rate: RATE,
        samples: if stereo {
            frames.into_iter().flatten().collect()
        } else {
            frames.into_iter().map(|f| f[0]).collect()
        },
    }
}

/// One instrument of a pattern, with its effects, one pass long.
fn render_part(
    pattern: &Pattern,
    part: &Part,
    tempo: f64,
    beats_per_bar: u8,
    sounds: &Sounds,
) -> Audio {
    let length = pattern_frames(pattern, tempo, beats_per_bar);
    let step = frames_per_step(tempo);
    let steps = pattern.steps(beats_per_bar);
    let mut out = vec![[0.0_f32; 2]; length];
    let mut stereo = false;
    let mut drum: Option<Vec<f32>> = None;
    let pad = match &part.instrument {
        Instrument::Sample { asset_id } => sounds.get(asset_id).map(|a| convert_channels(a, 1)),
        _ => None,
    };
    let mut played: HashMap<(u8, Option<u8>, usize), Voiced> = HashMap::new();
    // The notes that sound this time, which is every time: see `plays`.
    let seed = pattern.seed.unwrap_or(0);
    let notes: Vec<Note> = part
        .notes
        .iter()
        .filter(|n| u32::from(n.step) < steps && plays(seed, &part.name, n))
        .cloned()
        .collect();
    for note in &notes {
        let late = if note.step % 2 == 1 {
            f64::from(pattern.swing) * 0.33
        } else {
            0.0
        };
        // A roll splits the step for a hit, and the held note for a synth.
        let hits = note.roll.unwrap_or(1).max(1);
        let span = match part.instrument {
            Instrument::Synth { .. } => f64::from(note.length),
            _ => 1.0,
        } / f64::from(hits);
        for hit in 0..hits {
            let along = f64::from(note.step) + late + f64::from(hit) * span;
            let at = (along * step).round() as usize;
            match &part.instrument {
                Instrument::Synth { patch } => {
                    let before = (hit == 0 && patch.glide > 0.0)
                        .then(|| previous(&notes, note, steps))
                        .flatten();
                    let gate = (span * step).round() as usize;
                    // Parts repeat notes a lot; loudness is linear in
                    // velocity, so one rendering serves them all.
                    let sound = played
                        .entry((note.pitch, before, gate))
                        .or_insert_with(|| play_note(patch, note.pitch, before, gate, 1.0));
                    stereo |= sound.channels > 1;
                    add(&mut out, at, &sound.samples, sound.channels, note.velocity);
                }
                Instrument::Drum { voice } => {
                    let sound = drum.get_or_insert_with(|| render_drum(*voice));
                    add(&mut out, at, sound, 1, note.velocity * DRUM_LEVEL);
                }
                Instrument::Sample { .. } => {
                    if let Some(pad) = &pad {
                        add(&mut out, at, &pad.samples, 1, note.velocity);
                    }
                }
            }
        }
    }
    if let Instrument::Synth { patch } = &part.instrument
        && patch.has_effects()
    {
        loop_effects(patch, &mut out, step * f64::from(STEPS_PER_BEAT));
        stereo = true;
    }
    audio_of(out, stereo)
}

/// Audio the cache may keep beyond the last render: about 190 MB.
const PART_SAMPLES: usize = 48_000_000;

/// Rendered instrument parts, so that a change to the mix, the arrangement or
/// another part does not synthesise them again. Parts that play a library
/// sound only copy it, so they are not kept.
#[derive(Default)]
pub struct PartCache(Mutex<Kept>);

#[derive(Default)]
struct Kept {
    /// What a part was made from, when it was last used and the result.
    parts: HashMap<String, (u64, Arc<Audio>)>,
    renders: u64,
    clock: u64,
}

impl PartCache {
    fn kept(&self) -> MutexGuard<'_, Kept> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// How many parts have been synthesised.
    pub fn renders(&self) -> u64 {
        self.kept().renders
    }

    /// The parts of each pattern, rendering side by side those not yet held.
    fn parts(
        &self,
        patterns: &[&Pattern],
        tempo: f64,
        beats_per_bar: u8,
        sounds: &Sounds,
    ) -> Vec<Vec<Arc<Audio>>> {
        // Without a key a part is always rendered.
        let keys: Vec<Vec<Option<String>>> = patterns
            .iter()
            .map(|p| {
                let key = |part: &Part| {
                    // The seed and name only matter where something is left to chance.
                    let chosen_by = part
                        .notes
                        .iter()
                        .any(|n| n.chance.is_some())
                        .then(|| (p.seed.unwrap_or(0), &part.name));
                    let made_from = (
                        &part.instrument,
                        &part.notes,
                        tempo,
                        p.steps(beats_per_bar),
                        p.swing,
                        chosen_by,
                    );
                    match part.instrument {
                        Instrument::Sample { .. } => None,
                        _ => serde_json::to_string(&made_from).ok(),
                    }
                };
                p.parts.iter().map(key).collect()
            })
            .collect();
        let mut found: Vec<Vec<Option<Arc<Audio>>>> = Vec::new();
        let mut wanted = Vec::new();
        {
            let mut kept = self.kept();
            kept.clock += 1;
            let now = kept.clock;
            let mut asked = HashSet::new();
            for (p, keys) in keys.iter().enumerate() {
                let mut row = Vec::new();
                for (i, key) in keys.iter().enumerate() {
                    let held = key.as_ref().and_then(|k| kept.parts.get_mut(k));
                    row.push(held.map(|(used, audio)| {
                        *used = now;
                        audio.clone()
                    }));
                    // Two parts made the same way are rendered once.
                    if row[i].is_none() && key.as_ref().is_none_or(|k| asked.insert(k)) {
                        wanted.push((p, i));
                    }
                }
                found.push(row);
            }
        }

        let next = AtomicUsize::new(0);
        let threads = std::thread::available_parallelism()
            .map_or(1, |n| n.get())
            .saturating_sub(2)
            .clamp(1, wanted.len().max(1));
        let rendered: Vec<(usize, usize, Arc<Audio>)> = std::thread::scope(|scope| {
            let jobs: Vec<_> = (0..threads)
                .map(|_| {
                    scope.spawn(|| {
                        let mut made = Vec::new();
                        while let Some(&(p, i)) = wanted.get(next.fetch_add(1, Ordering::Relaxed)) {
                            let pattern = patterns[p];
                            let part = &pattern.parts[i];
                            let audio = render_part(pattern, part, tempo, beats_per_bar, sounds);
                            made.push((p, i, Arc::new(audio)));
                        }
                        made
                    })
                })
                .collect();
            jobs.into_iter()
                .flat_map(|job| job.join().unwrap_or_else(|p| std::panic::resume_unwind(p)))
                .collect()
        });

        let mut kept = self.kept();
        let now = kept.clock;
        for (p, i, audio) in rendered {
            kept.renders += 1;
            if let Some(key) = &keys[p][i] {
                kept.parts.insert(key.clone(), (now, audio.clone()));
            }
            found[p][i] = Some(audio);
        }
        let parts = found
            .into_iter()
            .zip(&keys)
            .map(|(row, keys)| {
                row.into_iter()
                    .zip(keys)
                    // A repeat of a part rendered above.
                    .filter_map(|(audio, key)| {
                        audio.or_else(|| Some(kept.parts.get(key.as_ref()?)?.1.clone()))
                    })
                    .collect()
            })
            .collect();
        kept.trim(now);
        parts
    }
}

impl Kept {
    /// Forget the parts used longest ago, but never one used at `now`.
    fn trim(&mut self, now: u64) {
        let mut total: usize = self.parts.values().map(|(_, a)| a.samples.len()).sum();
        while total > PART_SAMPLES {
            let oldest = self
                .parts
                .iter()
                .filter(|(_, (used, _))| *used < now)
                .min_by_key(|(_, (used, _))| *used)
                .map(|(key, _)| key.clone());
            let Some((_, audio)) = oldest.and_then(|key| self.parts.remove(&key)) else {
                break;
            };
            total -= audio.samples.len();
        }
    }
}

/// Whether a note with a chance sounds. The same seed, part, step and pitch
/// always answer the same, on every machine.
fn plays(seed: u32, part: &str, note: &Note) -> bool {
    let Some(chance) = note.chance else {
        return true;
    };
    let bytes = seed
        .to_le_bytes()
        .into_iter()
        .chain(part.bytes())
        .chain(note.step.to_le_bytes())
        .chain([note.pitch]);
    // FNV-1a, then SplitMix64's finisher to spread neighbouring inputs.
    let mut hash = bytes.fold(0xcbf2_9ce4_8422_2325_u64, |h, b| {
        (h ^ u64::from(b)).wrapping_mul(0x0100_0000_01b3)
    });
    hash = (hash ^ (hash >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    hash = (hash ^ (hash >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    hash ^= hash >> 31;
    ((hash >> 40) as f32) < chance * (1_u32 << 24) as f32
}

/// The pitch a note slides from: the nearest one that starts earlier, going
/// round the loop. Notes of the same chord do not slide from each other.
fn previous(notes: &[Note], note: &Note, steps: u32) -> Option<u8> {
    notes
        .iter()
        .filter(|n| n.step != note.step && u32::from(n.step) < steps)
        .min_by_key(|n| {
            let ago = (u32::from(note.step) + steps - u32::from(n.step)) % steps;
            (ago, n.pitch.abs_diff(note.pitch))
        })
        .map(|n| n.pitch)
}

fn amplitude(db: f32) -> f32 {
    // -60 is the bottom of the faders and means silence.
    if db <= -60.0 {
        0.0
    } else {
        10.0_f32.powf(db / 20.0)
    }
}

/// Left and right gain for a source of `channels` at `pan`.
fn pan_gains(pan: f32, channels: u16) -> [f32; 2] {
    if channels == 1 {
        // Constant power, -3 dB in the centre.
        let angle = (pan + 1.0) * std::f32::consts::FRAC_PI_4;
        [angle.cos(), angle.sin()]
    } else {
        [(1.0 - pan).min(1.0), (1.0 + pan).min(1.0)]
    }
}

/// Every pattern a clip plays.
fn render_used<'a>(song: &'a Song, sounds: &Sounds, cache: &PartCache) -> HashMap<&'a str, Audio> {
    let used: Vec<&Pattern> = song
        .patterns
        .iter()
        .filter(|p| {
            song.tracks
                .iter()
                .flat_map(|t| &t.clips)
                .any(|c| matches!(&c.source, ClipSource::Pattern { id } if *id == p.id))
        })
        .collect();
    let parts = cache.parts(&used, song.tempo, song.beats_per_bar, sounds);
    used.iter()
        .zip(parts)
        .map(|(p, parts)| {
            let length = pattern_frames(p, song.tempo, song.beats_per_bar);
            (p.id.as_str(), assemble(length, &parts))
        })
        .collect()
}

/// The whole arrangement in stereo. No limiter: the export matches the mix.
pub fn mix(song: &Song, sounds: &Sounds) -> Audio {
    mix_with(song, sounds, &PartCache::default())
}

/// `mix`, synthesising only the parts `cache` does not hold.
pub fn mix_with(song: &Song, sounds: &Sounds, cache: &PartCache) -> Audio {
    let frames = song.frames() as usize;
    let mut out = vec![0.0_f32; frames * 2];
    let patterns = render_used(song, sounds, cache);
    let any_solo = song.tracks.iter().any(|t| t.solo);
    let master = amplitude(song.master_db);
    for track in &song.tracks {
        if track.mute || (any_solo && !track.solo) {
            continue;
        }
        for clip in &track.clips {
            let (source, repeats) = match &clip.source {
                ClipSource::Asset { id } => (sounds.get(id).map(Arc::as_ref), false),
                ClipSource::Pattern { id } => (patterns.get(id.as_str()), true),
            };
            // A source that is gone or missing is silent.
            let Some(source) = source.filter(|s| s.frames() > 0) else {
                continue;
            };
            let channels = usize::from(source.channels);
            let gain = amplitude(track.gain_db) * amplitude(clip.gain_db) * master;
            let mut gain = gain;
            if repeats && source.channels > 1 {
                // As loud as the same pattern would be in mono.
                gain *= std::f32::consts::FRAC_1_SQRT_2;
            }
            let [left, right] = pan_gains(track.pan, source.channels);
            for i in 0..clip.length as usize {
                let mut at = clip.source_in as usize + i;
                if repeats {
                    at %= source.frames();
                } else if at >= source.frames() {
                    break;
                }
                let mut level = gain;
                if i < clip.fade_in as usize {
                    level *= i as f32 / clip.fade_in as f32;
                }
                let remaining = clip.length as usize - 1 - i;
                if remaining < clip.fade_out as usize {
                    level *= remaining as f32 / clip.fade_out as f32;
                }
                let frame = (clip.start as usize + i) * 2;
                out[frame] += source.samples[at * channels] * level * left;
                out[frame + 1] += source.samples[at * channels + channels - 1] * level * right;
            }
        }
    }
    Audio {
        channels: 2,
        rate: RATE,
        samples: out,
    }
}

/// The loop region of the mix. With `wrap`, what rings past its end from
/// clips that started inside it is added to the start, as it would sound the
/// second time round.
pub fn mix_region(song: &Song, sounds: &Sounds, (start, end): (u32, u32), wrap: bool) -> Audio {
    let (from, until) = (start as usize * 2, end as usize * 2);
    let cache = PartCache::default();
    let only = |keep: &dyn Fn(&SongClip) -> bool| {
        let mut part = song.clone();
        for track in &mut part.tracks {
            track.clips.retain(keep);
        }
        mix_with(&part, sounds, &cache).samples
    };
    // Nothing that begins after the region belongs in it.
    let whole = only(&|c| c.start < end);
    let mut samples = vec![0.0; until - from];
    for (out, &s) in samples.iter_mut().zip(whole.iter().skip(from)) {
        *out = s;
    }
    if wrap {
        let inside = only(&|c| c.start >= start && c.start < end);
        let length = samples.len();
        for (i, &s) in inside.iter().skip(until).enumerate() {
            samples[i % length] += s;
        }
    }
    Audio {
        channels: 2,
        rate: RATE,
        samples,
    }
}

/// Peak of every 50 ms, and the highest of them.
pub fn levels(samples: &[f32], channels: u16) -> (Vec<f32>, f32) {
    let window = RATE as usize / 20 * usize::from(channels);
    let levels: Vec<f32> = samples
        .chunks(window)
        .map(|c| c.iter().fold(0.0_f32, |m, s| m.max(s.abs())))
        .collect();
    let peak = levels.iter().fold(0.0_f32, |m, &l| m.max(l));
    (levels, peak)
}
