// Changes to a song, as pure functions. Each returns a new song, or the same
// one when the change is not allowed.

import type { Instrument } from "../../generated/Instrument.ts";
import type { Note } from "../../generated/Note.ts";
import type { Pattern } from "../../generated/Pattern.ts";
import type { Scale } from "../../generated/Scale.ts";
import type { Song } from "../../generated/Song.ts";
import type { SongClip } from "../../generated/SongClip.ts";
import type { Track } from "../../generated/Track.ts";
import { RATE } from "../../lib/format.ts";

export const MAX_TRACKS = 16;
export const MAX_SONG_FRAMES = 10 * 60 * RATE;
export const TRACK_COLOURS = ["#ff8a5c", "#5fd4ff", "#b6a2ff", "#ffd84d", "#7be495", "#ff8fc7"];
export const PITCH_NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
export const SCALES: Record<Scale, { name: string; steps: number[] }> = {
  major: { name: "Major", steps: [0, 2, 4, 5, 7, 9, 11] },
  minor: { name: "Minor", steps: [0, 2, 3, 5, 7, 8, 10] },
  dorian: { name: "Dorian", steps: [0, 2, 3, 5, 7, 9, 10] },
  mixolydian: { name: "Mixolydian", steps: [0, 2, 4, 5, 7, 9, 10] },
  majorPentatonic: { name: "Major pentatonic", steps: [0, 2, 4, 7, 9] },
  minorPentatonic: { name: "Minor pentatonic", steps: [0, 3, 5, 7, 10] },
};

export type Snap = "bar" | "beat" | "step" | "off";

export const newId = (): string => crypto.randomUUID();

export const framesPerStep = (tempo: number) => (RATE * 60) / tempo / 4;

export const patternSteps = (pattern: Pattern, beatsPerBar: number) => pattern.bars * beatsPerBar * 4;

export const patternFrames = (pattern: Pattern, song: Song) =>
  Math.round(patternSteps(pattern, song.beatsPerBar) * framesPerStep(song.tempo));

export function snapFrames(song: Song, snap: Snap) {
  const step = framesPerStep(song.tempo);
  if (snap === "bar") return step * 4 * song.beatsPerBar;
  if (snap === "beat") return step * 4;
  return snap === "step" ? step : 1;
}

export function snapTo(song: Song, snap: Snap, frames: number) {
  const size = snapFrames(song, snap);
  return Math.max(0, Math.round(Math.round(frames / size) * size));
}

/** How close an edge must be to pull. Never more than half the grid's spacing. */
const pull = (song: Song, snap: Snap, reach: number) =>
  snap === "off" ? reach : Math.min(reach, snapFrames(song, snap) / 2);

const closest = (frames: number[], to: number) =>
  [...frames].sort((a, b) => Math.abs(a - to) - Math.abs(b - to))[0];

/**
 * Where a clip dragged to `raw` on `track` should start. Besides the grid it
 * snaps against its neighbours and back to where it came from, neither of which
 * need be on the grid. `reach` is how far in frames an edge pulls.
 */
export function snapMove(song: Song, snap: Snap, track: Track, clip: SongClip, raw: number, reach: number) {
  const beside = track.clips
    .filter((c) => c.id !== clip.id)
    .flatMap((c) => [c.start + c.length, c.start - clip.length]);
  const open = [clip.start, ...beside].filter((start) => fits(track, { ...clip, start }));
  const near = (within: number) =>
    closest(
      open.filter((start) => Math.abs(start - raw) <= within),
      raw,
    );
  const grid = snapTo(song, snap, raw);
  const held = near(pull(song, snap, reach));
  if (held !== undefined) return held;
  if (fits(track, { ...clip, start: grid })) return grid;
  // The grid line is under a neighbour: settle against it instead.
  return near(Math.max(reach, snapFrames(song, snap))) ?? grid;
}

/** The same for one edge being trimmed to `raw`, which stops at a neighbour. */
export function snapEdge(
  song: Song,
  snap: Snap,
  track: Track,
  clip: SongClip,
  edge: "start" | "end",
  raw: number,
  reach: number,
) {
  const end = clip.start + clip.length;
  const others = track.clips.filter((c) => c.id !== clip.id);
  const limit =
    edge === "start"
      ? Math.max(0, ...others.map((c) => c.start + c.length).filter((at) => at <= clip.start))
      : Math.min(MAX_SONG_FRAMES, ...others.map((c) => c.start).filter((at) => at >= end));
  const home = edge === "start" ? clip.start : end;
  const within = pull(song, snap, reach);
  const held = closest(
    [home, limit].filter((at) => Math.abs(at - raw) <= within),
    raw,
  );
  const frame = held ?? snapTo(song, snap, raw);
  return edge === "start" ? Math.max(frame, limit) : Math.min(frame, limit);
}

export const songFrames = (song: Song) =>
  song.tracks.reduce((end, t) => t.clips.reduce((e, c) => Math.max(e, c.start + c.length), end), 0);

/** MIDI note name, middle C being C4. */
export const noteName = (pitch: number) => `${PITCH_NAMES[pitch % 12]}${Math.floor(pitch / 12) - 1}`;

/** Pitches of the song's scale from the root in `octave`, over two octaves, low first. */
export function scalePitches(key: number, scale: Scale, octave: number) {
  const root = 12 * (octave + 1) + key;
  const { steps } = SCALES[scale];
  return [0, 1].flatMap((o) => steps.map((s) => root + 12 * o + s)).concat(root + 24);
}

/** True if `clip` can sit on `track` without covering another clip. */
export function fits(track: Track, clip: SongClip) {
  const end = clip.start + clip.length;
  if (clip.start < 0 || clip.length < 1 || end > MAX_SONG_FRAMES) return false;
  return track.clips.every((c) => c.id === clip.id || end <= c.start || clip.start >= c.start + c.length);
}

/** The first place at or after `from` where `length` frames are free. */
export function freeStart(track: Track, from: number, length: number) {
  let start = from;
  for (const clip of [...track.clips].sort((a, b) => a.start - b.start)) {
    if (start + length <= clip.start) break;
    start = Math.max(start, clip.start + clip.length);
  }
  return start;
}

export function findClip(song: Song, id: string | null) {
  for (const track of song.tracks) {
    const clip = track.clips.find((c) => c.id === id);
    if (clip) return { track, clip };
  }
  return null;
}

const sorted = (clips: SongClip[]) => [...clips].sort((a, b) => a.start - b.start);

export const changeTrack = (song: Song, id: string, changes: Partial<Track>): Song => ({
  ...song,
  tracks: song.tracks.map((t) => (t.id === id ? { ...t, ...changes } : t)),
});

/** Put `clip` on a track, replacing any clip with the same id wherever it was. */
export function placeClip(song: Song, trackId: string, clip: SongClip): Song {
  const target = song.tracks.find((t) => t.id === trackId);
  if (!target || !fits(target, clip)) return song;
  return {
    ...song,
    tracks: song.tracks.map((t) => {
      const others = t.clips.filter((c) => c.id !== clip.id);
      return { ...t, clips: t.id === trackId ? sorted([...others, clip]) : others };
    }),
  };
}

export const removeClip = (song: Song, id: string): Song => ({
  ...song,
  tracks: song.tracks.map((t) => ({ ...t, clips: t.clips.filter((c) => c.id !== id) })),
});

export function duplicateClip(song: Song, id: string, copyId = newId()): Song {
  const found = findClip(song, id);
  if (!found) return song;
  const { track, clip } = found;
  const start = freeStart(track, clip.start + clip.length, clip.length);
  return placeClip(song, track.id, { ...clip, id: copyId, start });
}

export function splitClip(song: Song, id: string, at: number, rightId = newId()): Song {
  const found = findClip(song, id);
  if (!found) return song;
  const { track, clip } = found;
  const first = Math.round(at) - clip.start;
  if (first <= 0 || first >= clip.length) return song;
  const left = { ...clip, length: first, fadeIn: Math.min(clip.fadeIn, first), fadeOut: 0 };
  const rest = clip.length - first;
  const right = {
    ...clip,
    id: rightId,
    start: clip.start + first,
    sourceIn: clip.sourceIn + first,
    length: rest,
    fadeIn: 0,
    fadeOut: Math.min(clip.fadeOut, rest),
  };
  return changeTrack(song, track.id, {
    clips: sorted([...track.clips.filter((c) => c.id !== id), left, right]),
  });
}

/**
 * Drag one edge of a clip to `frame`. The source stays where it is, so
 * trimming the start also moves the offset into it.
 */
export function trimClip(song: Song, id: string, edge: "start" | "end", frame: number): Song {
  const found = findClip(song, id);
  if (!found) return song;
  const { track, clip } = found;
  const end = clip.start + clip.length;
  let next: SongClip;
  if (edge === "start") {
    // Cannot reach back past the beginning of the source.
    const start = Math.min(end - 1, Math.max(frame, clip.start - clip.sourceIn, 0));
    next = { ...clip, start, sourceIn: clip.sourceIn + start - clip.start, length: end - start };
  } else {
    next = { ...clip, length: Math.max(1, frame - clip.start) };
  }
  next.fadeIn = Math.min(next.fadeIn, next.length);
  next.fadeOut = Math.min(next.fadeOut, next.length - next.fadeIn);
  return placeClip(song, track.id, next);
}

/**
 * Let these clips play `frames` of their sound, pushing what follows them on the
 * same track later. A track with no room left is left as it was.
 */
export function makeRoom(song: Song, ids: string[], frames: number): Song {
  return {
    ...song,
    tracks: song.tracks.map((track) => {
      if (!track.clips.some((c) => ids.includes(c.id))) return track;
      let end = 0;
      const clips = sorted(track.clips).map((clip) => {
        const start = Math.max(clip.start, end);
        const length = ids.includes(clip.id) ? Math.max(clip.length, frames - clip.sourceIn) : clip.length;
        end = start + length;
        return { ...clip, start, length };
      });
      return end > MAX_SONG_FRAMES ? track : { ...track, clips };
    }),
  };
}

export function addTrack(song: Song, name = `Track ${song.tracks.length + 1}`, id = newId()): Song {
  if (song.tracks.length >= MAX_TRACKS) return song;
  const color = TRACK_COLOURS[song.tracks.length % TRACK_COLOURS.length] as string;
  const track: Track = { id, name, color, gainDb: 0, pan: 0, mute: false, solo: false, clips: [] };
  return { ...song, tracks: [...song.tracks, track] };
}

/**
 * Change the tempo. Clips stay on their beats; pattern clips keep their length
 * in bars; audio is never stretched, and a clip that would now overlap is
 * pushed later.
 */
export function setTempo(song: Song, tempo: number): Song {
  const next = Math.min(240, Math.max(40, tempo));
  if (next === song.tempo) return song;
  const ratio = song.tempo / next;
  const scale = (frames: number) => Math.round(frames * ratio);
  return {
    ...song,
    tempo: next,
    loopRegion: song.loopRegion && [scale(song.loopRegion[0]), scale(song.loopRegion[1])],
    tracks: song.tracks.map((track) => {
      let end = 0;
      const clips = track.clips.map((clip) => {
        const pattern = clip.source.kind === "pattern";
        const length = pattern ? Math.max(1, scale(clip.length)) : clip.length;
        const start = Math.max(end, scale(clip.start));
        end = start + length;
        const sourceIn = pattern ? scale(clip.sourceIn) : clip.sourceIn;
        const fadeIn = Math.min(clip.fadeIn, length);
        return { ...clip, start, length, sourceIn, fadeIn, fadeOut: Math.min(clip.fadeOut, length - fadeIn) };
      });
      return { ...track, clips };
    }),
  };
}

export const changePattern = (song: Song, id: string, change: (p: Pattern) => Pattern): Song => ({
  ...song,
  patterns: song.patterns.map((p) => (p.id === id ? change(p) : p)),
});

export function newPattern(song: Song, id = newId()): Pattern {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const name = [...letters].find((l) => !song.patterns.some((p) => p.name === l)) ?? "New";
  const drum = (voice: "kick" | "snare" | "closedHat", label: string) => ({
    name: label,
    instrument: { type: "drum" as const, voice },
    notes: [],
  });
  return {
    id,
    name,
    bars: 1,
    swing: 0,
    parts: [drum("kick", "Kick"), drum("snare", "Snare"), drum("closedHat", "Closed hat")],
  };
}

/** Remove a pattern and every clip that plays it. */
export const removePattern = (song: Song, id: string): Song => ({
  ...song,
  patterns: song.patterns.filter((p) => p.id !== id),
  tracks: song.tracks.map((t) => ({
    ...t,
    clips: t.clips.filter((c) => !(c.source.kind === "pattern" && c.source.id === id)),
  })),
});

export const changePart = (
  song: Song,
  patternId: string,
  index: number,
  changes: { name?: string; instrument?: Instrument; notes?: Note[]; locked?: boolean },
): Song =>
  changePattern(song, patternId, (p) => ({
    ...p,
    parts: p.parts.map((part, i) => (i === index ? { ...part, ...changes } : part)),
  }));

/** What clicking a step changes. */
export type StepMode = "notes" | "velocity" | "chance" | "roll";

/** The next quieter or less likely value, wrapping back to full. */
const lower = (now: number) => [0.75, 0.5, 0.25].find((v) => v < now - 1e-6) ?? 1;

/** Move one note's velocity, chance or roll on to its next value. */
export function cycleNote(notes: Note[], at: Note, mode: Exclude<StepMode, "notes">): Note[] {
  return notes.map((n) => {
    if (n !== at) return n;
    if (mode === "velocity") return { ...n, velocity: lower(n.velocity) };
    if (mode === "chance") {
      const chance = lower(n.chance ?? 1);
      const { chance: _, ...rest } = n;
      return chance < 1 ? { ...rest, chance } : rest;
    }
    const roll = ((n.roll ?? 1) % 4) + 1;
    const { roll: _, ...rest } = n;
    return roll > 1 ? { ...rest, roll } : rest;
  });
}

/** Add the note, or remove the one already starting on that step and pitch. */
export function toggleNote(notes: Note[], note: Note, pitched: boolean): Note[] {
  const same = (n: Note) => n.step === note.step && (!pitched || n.pitch === note.pitch);
  return notes.some(same) ? notes.filter((n) => !same(n)) : [...notes, note];
}
