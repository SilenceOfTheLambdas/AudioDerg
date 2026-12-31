// Notes for melodies, as pure functions: keeping in key, chords, whole bars and
// a suggested tune written by set rules.
import type { Note } from "../../generated/Note.ts";
import type { Song } from "../../generated/Song.ts";
import { SCALES } from "./edit.ts";

type Key = Pick<Song, "key" | "scale">;

export const inKey = (song: Key, pitch: number) =>
  SCALES[song.scale].steps.includes((((pitch - song.key) % 12) + 12) % 12);

/** Every pitch of the key, low first. */
export const ladder = (song: Key) => Array.from({ length: 128 }, (_, p) => p).filter((p) => inKey(song, p));

/** `degrees` notes of the key above `pitch`, or below when negative. */
export function up(song: Key, pitch: number, degrees: number) {
  const all = ladder(song);
  let at = 0;
  while (at + 1 < all.length && (all[at + 1] as number) <= pitch) at++;
  return all[Math.max(0, Math.min(all.length - 1, at + degrees))] as number;
}

export type Shape = "note" | "chord" | "rich" | "octave";

/** The pitches one click places, built upwards from `root` within the key. */
export function shapeAt(song: Key, root: number, shape: Shape) {
  const degrees = {
    note: [],
    chord: [2, 4],
    rich: [2, 4, 6],
    octave: [SCALES[song.scale].steps.length],
  }[shape];
  return [root, ...degrees.map((d) => up(song, root, d))].filter((p, i, all) => all.indexOf(p) === i);
}

const overlap = (a: Note, b: Note) =>
  a.pitch === b.pitch && a.step < b.step + b.length && b.step < a.step + a.length;

/**
 * `notes` with `added` put in. Where they meet at one pitch the new note wins:
 * an earlier one is cut short and one starting inside it goes.
 */
export function putNotes(notes: Note[], added: Note[]): Note[] {
  const kept = notes.flatMap((n) => {
    const over = added.find((a) => overlap(a, n));
    if (!over) return [n];
    return n.step < over.step ? [{ ...n, length: over.step - n.step }] : [];
  });
  return [...kept, ...added];
}

/** One bar's notes, with steps counted from its start. */
export const copyBar = (notes: Note[], bar: number, steps: number) =>
  notes.filter((n) => Math.floor(n.step / steps) === bar).map((n) => ({ ...n, step: n.step - bar * steps }));

/** `notes` with bar `bar` replaced by `copied`. */
export function pasteBar(notes: Note[], copied: Note[], bar: number, steps: number): Note[] {
  const others = notes.filter((n) => Math.floor(n.step / steps) !== bar);
  return putNotes(
    others,
    copied.map((n) => ({ ...n, step: n.step + bar * steps })),
  );
}

/** Every bar made the same as bar `bar`. */
export function repeatBar(notes: Note[], bar: number, bars: number, steps: number): Note[] {
  const copied = copyBar(notes, bar, steps);
  return Array.from({ length: bars }, (_, i) => i).reduce((all, i) => pasteBar(all, copied, i, steps), notes);
}

/** What an instrument is for, going by its name. */
export type Role = "bass" | "chords" | "tune";
export const roleOf = (name: string): Role =>
  /bass/i.test(name) ? "bass" : /pad|string|chord|choir|glass/i.test(name) ? "chords" : "tune";

/** Where an instrument of this role usually plays: the key's note in its octave. */
export const homeOf = (song: Key, role: Role) => song.key + { bass: 36, chords: 48, tune: 60 }[role];

/** Numbers from 0 to 1 that depend only on the seed. */
function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The chord of each bar, as degrees above the key's note. */
const PROGRESSIONS = [
  [0, 5, 2, 6],
  [0, 3, 4, 0],
  [0, 5, 3, 4],
  [0, 6, 5, 6],
];
const RHYTHMS: Record<"bass" | "tune", number[][]> = {
  bass: [
    [0, 8],
    [0, 6, 8, 14],
    [0, 4, 8, 12],
    [0, 3, 6, 8, 11, 14],
  ],
  tune: [
    [0, 4, 8, 12],
    [0, 2, 4, 8, 10, 12],
    [0, 6, 8, 12, 14],
    [0, 4, 6, 8, 12],
  ],
};

/**
 * A starting tune: chord notes on the strong beats and small steps between
 * them, ending on the key's note. The same seed always writes the same one.
 */
export function suggest(song: Key, role: Role, bars: number, steps: number, seed: number): Note[] {
  const next = random(seed);
  const pick = <T>(from: T[]) => from[Math.floor(next() * from.length)] as T;
  const home = homeOf(song, role);
  const progression = pick(PROGRESSIONS);
  const note = (step: number, length: number, pitch: number, velocity: number): Note => ({
    step,
    length,
    pitch,
    velocity,
  });
  const chord = (bar: number) => up(song, home, progression[bar % progression.length] as number);

  if (role === "chords") {
    return Array.from({ length: bars }, (_, bar) => bar).flatMap((bar) =>
      shapeAt(song, chord(bar), "chord").map((pitch) => note(bar * steps, steps, pitch, 0.6)),
    );
  }
  // One rhythm for most bars makes it sound intended; every second bar may differ.
  const main = pick(RHYTHMS[role]);
  const other = pick(RHYTHMS[role]);
  const notes: Note[] = [];
  let last = home;
  for (let bar = 0; bar < bars; bar++) {
    const starts = (bar % 2 === 0 ? main : other).filter((s) => s < steps);
    const root = chord(bar);
    for (const [i, start] of starts.entries()) {
      let pitch: number;
      if (role === "bass") {
        pitch = i === 0 ? root : pick([root, root, up(song, root, 4), up(song, root, 7)]);
      } else if (start % 8 === 0) {
        // The chord note nearest where the tune is.
        const tones = shapeAt(song, root, "chord");
        pitch = tones.reduce((a, b) => (Math.abs(b - last) < Math.abs(a - last) ? b : a));
      } else {
        pitch = up(song, last, pick([-2, -1, -1, 1, 1, 2]));
        // Stay within an octave and a half of home.
        if (pitch < home - 5 || pitch > home + 14) pitch = up(song, last, pitch > last ? -1 : 1);
      }
      last = pitch;
      const end = starts[i + 1] ?? steps;
      notes.push(note(bar * steps + start, end - start, pitch, start % 8 === 0 ? 0.85 : 0.7));
    }
  }
  // Come to rest on the key's note.
  const final = notes.at(-1);
  if (final) final.pitch = home;
  return notes;
}
