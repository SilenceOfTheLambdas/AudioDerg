//! A rule-based, seeded loop generator. It writes drums, bass, harmony and
//! melody as ordinary patterns, so every note can be changed afterwards.

use ad_core::{
    ClipSource, ComposeRequest, Instrument, Mood, Note, Part, Pattern, Result, Scale, Song,
    SongClip, Track,
};
use ad_dsp::dsp::{Random, derive_seed};
use ad_dsp::{DrumVoice, synth_presets};

/// One generated part: the track it belongs on and its patterns, in order.
pub struct Line {
    pub track: &'static str,
    /// A starting level that leaves headroom for the four together.
    pub gain_db: f32,
    pub patterns: Vec<Pattern>,
}

struct Style {
    bass: &'static str,
    harmony: &'static str,
    melody: &'static str,
    /// Chance of a hat on each step.
    hats: f64,
    /// Chance of a melody note starting on each eighth.
    busy: f64,
    /// Kick steps within a beat-group of 16.
    kicks: &'static [u16],
    snares: &'static [u16],
}

fn style(mood: Mood) -> Style {
    let s = |bass, harmony, melody, hats, busy, kicks, snares| Style {
        bass,
        harmony,
        melody,
        hats,
        busy,
        kicks,
        snares,
    };
    match mood {
        Mood::Calm => s(
            "Deep bass",
            "Glass pad",
            "Soft lead",
            0.15,
            0.35,
            &[0][..],
            &[][..],
        ),
        Mood::Tense => s(
            "Bass",
            "Pad",
            "Pluck",
            0.8,
            0.45,
            &[0, 3, 8, 11][..],
            &[12][..],
        ),
        Mood::Heroic => s(
            "Bass",
            "Pad",
            "Lead",
            0.45,
            0.55,
            &[0, 6, 8][..],
            &[4, 12][..],
        ),
        Mood::Mysterious => s("Deep bass", "Pad", "Pluck", 0.2, 0.3, &[0, 10][..], &[][..]),
        Mood::Upbeat => s(
            "Bass",
            "Pad",
            "Chiptune",
            0.6,
            0.65,
            &[0, 4, 8, 12][..],
            &[4, 12][..],
        ),
        Mood::Melancholy => s(
            "Deep bass",
            "Glass pad",
            "Soft lead",
            0.25,
            0.3,
            &[0, 8][..],
            &[12][..],
        ),
    }
}

/// A number in 0..1.
pub(crate) fn unit(random: &mut Random) -> f64 {
    (random.bipolar() + 1.0) / 2.0
}

pub(crate) fn pick<T: Copy>(random: &mut Random, from: &[T]) -> T {
    from[((unit(random) * from.len() as f64) as usize).min(from.len() - 1)]
}

fn instrument(name: &str) -> Instrument {
    let presets = synth_presets();
    let patch = presets
        .iter()
        .find(|p| p.name == name)
        .unwrap_or(&presets[0])
        .patch
        .clone();
    Instrument::Synth { patch }
}

/// Seven-note scale that chords are built from.
pub(crate) fn harmony_scale(scale: Scale) -> &'static [u8] {
    match scale {
        Scale::MajorPentatonic => Scale::Major.steps(),
        Scale::MinorPentatonic => Scale::Minor.steps(),
        other => other.steps(),
    }
}

/// MIDI note of a scale degree counted from the root in `octave` (4 is middle).
fn note_at(key: u8, steps: &[u8], degree: usize, octave: u8) -> u8 {
    12 * (octave + 1) + key + steps[degree % steps.len()] + 12 * (degree / steps.len()) as u8
}

/// Chords likely to follow each degree (0 is the tonic).
const NEXT: [&[usize]; 7] = [
    &[3, 4, 5, 3, 4, 1],
    &[4, 4, 6, 3],
    &[5, 3, 5],
    &[4, 0, 1, 4],
    &[0, 0, 5, 3],
    &[3, 1, 4, 3],
    &[0, 2, 5],
];

pub(crate) fn chords(random: &mut Random, bars: usize) -> Vec<usize> {
    let mut chord = 0;
    let mut out = Vec::with_capacity(bars);
    for bar in 0..bars {
        out.push(chord);
        chord = pick(random, NEXT[chord]);
        // Lead back home at the end so the loop turns over naturally.
        if bar + 2 == bars {
            chord = pick(random, &[4, 3, 4]);
        }
    }
    out
}

fn note(step: u16, length: u16, pitch: u8, velocity: f32) -> Note {
    Note {
        step,
        length,
        pitch,
        velocity,
        chance: None,
        roll: None,
    }
}

/// Generate `request.bars` bars, in patterns of up to four.
pub fn compose(request: ComposeRequest, key: u8, scale: Scale, beats_per_bar: u8) -> Vec<Line> {
    let bars = usize::from(request.bars.clamp(2, 16));
    let style = style(request.mood);
    let random = |stream: u64| Random::new(derive_seed(&[u64::from(request.seed), stream]));
    let steps = u16::from(beats_per_bar) * 4;
    let tones = harmony_scale(scale);
    let progression = chords(&mut random(1), bars);
    let (mut drum_rng, mut bass_rng, mut melody_rng) = (random(2), random(3), random(4));

    // The rhythm of one bar of melody, reused so it sounds like a tune.
    let motif: Vec<(u16, u16)> = {
        let mut rhythm = random(5);
        let mut out = Vec::new();
        let mut step = 0;
        while step < steps {
            let length = pick(&mut rhythm, &[2, 2, 4]).min(steps - step);
            if step == 0 || unit(&mut rhythm) < style.busy {
                out.push((step, length));
            }
            step += length;
        }
        out
    };

    let voices = [DrumVoice::Kick, DrumVoice::Snare, DrumVoice::ClosedHat];
    let mut drum_bars: [Vec<Vec<Note>>; 3] = Default::default();
    let (mut bass, mut harmony, mut melody) = (Vec::new(), Vec::new(), Vec::new());
    let mut melody_degree = 7_usize;
    for (bar, &chord) in progression.iter().enumerate() {
        let fill = bar % 4 == 3;
        let mut kick: Vec<Note> = style
            .kicks
            .iter()
            .filter(|&&s| s < steps)
            .map(|&s| note(s, 1, 36, 0.95))
            .collect();
        if fill && unit(&mut drum_rng) < 0.6 {
            kick.push(note(steps - 2, 1, 36, 0.7));
        }
        let mut snare: Vec<Note> = style
            .snares
            .iter()
            .filter(|&&s| s < steps)
            .map(|&s| note(s, 1, 38, 0.85))
            .collect();
        if fill && !style.snares.is_empty() {
            snare.push(note(steps - 1, 1, 38, 0.45));
        }
        let hats = (0..steps)
            .filter(|s| {
                let chance = if s % 2 == 0 {
                    style.hats + 0.25
                } else {
                    style.hats * 0.6
                };
                unit(&mut drum_rng) < chance
            })
            .map(|s| note(s, 1, 42, if s % 4 == 0 { 0.6 } else { 0.35 }))
            .collect();
        drum_bars[0].push(kick);
        drum_bars[1].push(snare);
        drum_bars[2].push(hats);

        let root = note_at(key, tones, chord, 2);
        let fifth = note_at(key, tones, chord + 4, 2);
        let line = if style.busy > 0.4 {
            (0..steps / 2)
                .map(|i| {
                    let pitch = if i % 2 == 1 && unit(&mut bass_rng) < 0.35 {
                        fifth
                    } else {
                        root
                    };
                    note(i * 2, 2, pitch, if i % 2 == 0 { 0.85 } else { 0.6 })
                })
                .collect()
        } else {
            vec![
                note(0, steps / 2, root, 0.8),
                note(
                    steps / 2,
                    steps / 2,
                    pick(&mut bass_rng, &[root, fifth]),
                    0.65,
                ),
            ]
        };
        bass.push(line);

        harmony.push(
            [0, 2, 4]
                .map(|above| note(0, steps, note_at(key, tones, chord + above, 3), 0.6))
                .to_vec(),
        );

        let scale_tones = scale.steps();
        let line = motif
            .iter()
            .map(|&(step, length)| {
                if step % 8 == 0 && scale_tones.len() == 7 {
                    // Strong beats land on a note of the chord.
                    melody_degree = 7 + (chord + pick(&mut melody_rng, &[0, 2, 4])) % 7;
                } else {
                    let walk: isize = pick(&mut melody_rng, &[-2, -1, -1, 1, 1, 2]);
                    melody_degree = melody_degree.saturating_add_signed(walk).clamp(3, 13);
                }
                note(
                    step,
                    length,
                    note_at(key, scale_tones, melody_degree, 3),
                    0.7,
                )
            })
            .collect();
        melody.push(line);
    }

    // Join bars into patterns of at most four.
    let build = |label: &str, parts: &[(&str, Instrument, &Vec<Vec<Note>>)]| -> Vec<Pattern> {
        (0..bars)
            .step_by(4)
            .enumerate()
            .map(|(section, first)| {
                let count = (bars - first).min(4);
                Pattern {
                    id: format!("gen-{}-{label}-{section}", request.seed),
                    name: format!("{label} {}", section + 1),
                    bars: count as u8,
                    swing: 0.0,
                    seed: None,
                    parts: parts
                        .iter()
                        .map(|(name, instrument, source)| Part {
                            name: (*name).into(),
                            instrument: instrument.clone(),
                            notes: (0..count)
                                .flat_map(|bar| {
                                    source[first + bar].iter().map(move |n| Note {
                                        step: n.step + bar as u16 * steps,
                                        ..*n
                                    })
                                })
                                .collect(),
                            locked: false,
                        })
                        .collect(),
                }
            })
            .collect()
    };
    let drum_parts: Vec<(&str, Instrument, &Vec<Vec<Note>>)> = ["Kick", "Snare", "Hat"]
        .into_iter()
        .zip(voices)
        .zip(&drum_bars)
        .map(|((name, voice), bars)| (name, Instrument::Drum { voice }, bars))
        .collect();
    vec![
        Line {
            track: "Drums",
            gain_db: -3.0,
            patterns: build("Drums", &drum_parts),
        },
        Line {
            track: "Bass",
            gain_db: -5.0,
            patterns: build("Bass", &[("Bass", instrument(style.bass), &bass)]),
        },
        Line {
            track: "Harmony",
            gain_db: -6.0,
            patterns: build(
                "Harmony",
                &[("Chords", instrument(style.harmony), &harmony)],
            ),
        },
        Line {
            track: "Melody",
            gain_db: -4.0,
            patterns: build("Melody", &[("Melody", instrument(style.melody), &melody)]),
        },
    ]
}

/// Track colours, in order.
const COLOURS: [&str; 4] = ["#ff8a5c", "#5fd4ff", "#b6a2ff", "#ffd84d"];

/// Put a generated loop into the song, after whatever is there, on tracks named
/// for each part. Nothing already in the song is changed, except that the loop
/// region moves to the new music.
pub fn add_loop(song: &Song, request: ComposeRequest) -> Result<Song> {
    let mut song = song.clone();
    let lines = compose(request, song.key, song.scale, song.beats_per_bar);
    // Start on the next bar line.
    let bar = (f64::from(crate::RATE) * 60.0 / song.tempo * f64::from(song.beats_per_bar)).round();
    let start = ((f64::from(song.frames()) / bar - 0.001).ceil().max(0.0) * bar) as u32;
    let mut end = start;
    for (line, colour) in lines.into_iter().zip(COLOURS) {
        let index = match song.tracks.iter().position(|t| t.name == line.track) {
            Some(index) => index,
            None => {
                let id = unused(line.track, |id| song.tracks.iter().any(|t| t.id == id));
                song.tracks.push(Track {
                    id,
                    name: line.track.into(),
                    color: colour.into(),
                    gain_db: line.gain_db,
                    pan: 0.0,
                    mute: false,
                    solo: false,
                    clips: Vec::new(),
                });
                song.tracks.len() - 1
            }
        };
        let mut at = start;
        for mut pattern in line.patterns {
            pattern.id = unused(&pattern.id, |id| song.patterns.iter().any(|p| p.id == id));
            let length = crate::pattern_frames(&pattern, song.tempo, song.beats_per_bar) as u32;
            song.tracks[index].clips.push(SongClip {
                id: format!("{}-clip", pattern.id),
                source: ClipSource::Pattern {
                    id: pattern.id.clone(),
                },
                start: at,
                source_in: 0,
                length,
                gain_db: 0.0,
                fade_in: 0,
                fade_out: 0,
            });
            song.patterns.push(pattern);
            at = at.saturating_add(length);
        }
        end = end.max(at);
    }
    song.loop_region = Some((start, end));
    song.validated()
}

pub(crate) fn unused(base: &str, taken: impl Fn(&str) -> bool) -> String {
    let mut id = base.to_string();
    let mut n = 2;
    while taken(&id) {
        id = format!("{base}-{n}");
        n += 1;
    }
    id
}
