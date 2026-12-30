//! Renders patterns and mixes the arrangement. Playback plays this buffer and
//! export writes it, so what you hear is what you get.

use std::collections::HashMap;
use std::sync::Arc;

use ad_core::{ClipSource, Instrument, Note, Pattern, STEPS_PER_BEAT, Song, SongClip};
use ad_dsp::{DrumVoice, Voiced, loop_effects, play_note, render_drum};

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
    let length = pattern_frames(pattern, tempo, beats_per_bar);
    let step = frames_per_step(tempo);
    let steps = pattern.steps(beats_per_bar);
    let mut out = vec![[0.0_f32; 2]; length];
    let mut stereo = false;
    let mut drums: HashMap<DrumVoice, Vec<f32>> = HashMap::new();
    for part in &pattern.parts {
        let pad = match &part.instrument {
            Instrument::Sample { asset_id } => sounds.get(asset_id).map(|a| convert_channels(a, 1)),
            _ => None,
        };
        let mut played: HashMap<(u8, Option<u8>, u16), Voiced> = HashMap::new();
        // Effects belong to the part, so it is mixed by itself first.
        let mut own = match &part.instrument {
            Instrument::Synth { patch } if patch.has_effects() => vec![[0.0_f32; 2]; length],
            _ => Vec::new(),
        };
        let target = if own.is_empty() { &mut out } else { &mut own };
        for note in part.notes.iter().filter(|n| u32::from(n.step) < steps) {
            let late = if note.step % 2 == 1 {
                f64::from(pattern.swing) * 0.33
            } else {
                0.0
            };
            let at = ((f64::from(note.step) + late) * step).round() as usize;
            match &part.instrument {
                Instrument::Synth { patch } => {
                    let before = (patch.glide > 0.0)
                        .then(|| previous(&part.notes, note, steps))
                        .flatten();
                    // Parts repeat notes a lot; loudness is linear in
                    // velocity, so one rendering serves them all.
                    let sound = played
                        .entry((note.pitch, before, note.length))
                        .or_insert_with(|| {
                            let gate = (f64::from(note.length) * step).round() as usize;
                            play_note(patch, note.pitch, before, gate, 1.0)
                        });
                    stereo |= sound.channels > 1;
                    add(target, at, &sound.samples, sound.channels, note.velocity);
                }
                Instrument::Drum { voice } => {
                    let hit = drums.entry(*voice).or_insert_with(|| render_drum(*voice));
                    add(target, at, hit, 1, note.velocity * DRUM_LEVEL);
                }
                Instrument::Sample { .. } => {
                    if let Some(pad) = &pad {
                        add(target, at, &pad.samples, 1, note.velocity);
                    }
                }
            }
        }
        if let Instrument::Synth { patch } = &part.instrument
            && !own.is_empty()
        {
            loop_effects(patch, &mut own, step * f64::from(STEPS_PER_BEAT));
            stereo = true;
            for (slot, frame) in out.iter_mut().zip(&own) {
                slot[0] += frame[0];
                slot[1] += frame[1];
            }
        }
    }
    Audio {
        channels: 1 + u16::from(stereo),
        rate: RATE,
        samples: if stereo {
            out.into_iter().flatten().collect()
        } else {
            out.into_iter().map(|f| f[0]).collect()
        },
    }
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

/// Every pattern a clip plays, rendered side by side.
fn render_used<'a>(song: &'a Song, sounds: &Sounds) -> HashMap<&'a str, Audio> {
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
    let threads = std::thread::available_parallelism()
        .map_or(1, |n| n.get())
        .saturating_sub(2)
        .max(1);
    let per_thread = used.len().div_ceil(threads).max(1);
    std::thread::scope(|scope| {
        let jobs: Vec<_> = used
            .chunks(per_thread)
            .map(|chunk| {
                scope.spawn(move || {
                    chunk
                        .iter()
                        .map(|p| {
                            let audio = render_pattern(p, song.tempo, song.beats_per_bar, sounds);
                            (p.id.as_str(), audio)
                        })
                        .collect::<Vec<_>>()
                })
            })
            .collect();
        jobs.into_iter()
            .flat_map(|job| job.join().unwrap_or_else(|p| std::panic::resume_unwind(p)))
            .collect()
    })
}

/// The whole arrangement in stereo. No limiter: the export matches the mix.
pub fn mix(song: &Song, sounds: &Sounds) -> Audio {
    let frames = song.frames() as usize;
    let mut out = vec![0.0_f32; frames * 2];
    let patterns = render_used(song, sounds);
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
    let only = |keep: &dyn Fn(&SongClip) -> bool| {
        let mut part = song.clone();
        for track in &mut part.tracks {
            track.clips.retain(keep);
        }
        mix(&part, sounds).samples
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
