// A square map of drum grooves. Anywhere on it blends the nearest four, and each
// lane's density says how far down its list of likely hits to go. The result is
// ordinary notes, so playing, saving and exporting need nothing new.
import type { DrumVoice } from "../../generated/DrumVoice.ts";
import type { Note } from "../../generated/Note.ts";
import type { Part } from "../../generated/Part.ts";
import type { Pattern } from "../../generated/Pattern.ts";

export type BeatSettings = {
  /** Steady (0) to broken (1). */
  x: number;
  /** Laid back (0) to driving (1). */
  y: number;
  /** How many of each lane's hits play, 0 to 1. */
  kick: number;
  snare: number;
  hat: number;
  /** The other drums. Unset until asked for, so their rows are left alone. */
  openHat?: number;
  clap?: number;
  toms?: number;
  cymbal?: number;
  /** How far bars stray from the map, 0 to 1. */
  variation: number;
  seed: number;
};

export const BEAT_DEFAULTS: BeatSettings = {
  x: 0.25,
  y: 0.5,
  kick: 0.5,
  snare: 0.5,
  hat: 0.5,
  variation: 0,
  seed: 1,
};

type Lane = "kick" | "snare" | "hat" | "openHat" | "clap" | "lowTom" | "highTom" | "cymbal";
type Setting = "kick" | "snare" | "hat" | "openHat" | "clap" | "toms" | "cymbal";
export const BEAT_LANES: { lane: Lane; setting: Setting; voice: DrumVoice; name: string; pitch: number }[] = [
  { lane: "kick", setting: "kick", voice: "kick", name: "Kick", pitch: 36 },
  { lane: "snare", setting: "snare", voice: "snare", name: "Snare", pitch: 38 },
  { lane: "hat", setting: "hat", voice: "closedHat", name: "Closed hat", pitch: 42 },
  { lane: "openHat", setting: "openHat", voice: "openHat", name: "Open hat", pitch: 46 },
  { lane: "clap", setting: "clap", voice: "clap", name: "Clap", pitch: 39 },
  { lane: "lowTom", setting: "toms", voice: "lowTom", name: "Low tom", pitch: 45 },
  { lane: "highTom", setting: "toms", voice: "highTom", name: "High tom", pitch: 50 },
  { lane: "cymbal", setting: "cymbal", voice: "cymbal", name: "Cymbal", pitch: 49 },
];

/** Places on the map, with how much of each drum, under names that say what they sound like. */
export const BEAT_STYLES: (Partial<BeatSettings> & { name: string })[] = [
  { name: "Gentle", x: 0, y: 0, kick: 0.5, snare: 0.4, hat: 0.4 },
  { name: "Steady pulse", x: 0, y: 0.5, kick: 0.5, snare: 0.5, hat: 0.5 },
  { name: "Dance", x: 0, y: 1, kick: 0.6, snare: 0.3, hat: 0.6, openHat: 0.6, clap: 0.5 },
  { name: "Funky", x: 0.5, y: 0.5, kick: 0.6, snare: 0.6, hat: 0.8, openHat: 0.3 },
  { name: "Sneaking", x: 1, y: 0, kick: 0.4, snare: 0.3, hat: 0.7 },
  { name: "Chase", x: 1, y: 0.6, kick: 0.6, snare: 0.6, hat: 0.9, toms: 0.4 },
  { name: "Battle", x: 0.75, y: 1, kick: 0.8, snare: 0.7, hat: 0.6, toms: 0.7, cymbal: 0.6 },
];

const EXTRAS = ["openHat", "clap", "toms", "cymbal"] as const;

/** The settings with a style chosen; drums it does not use fall silent if the map had written them. */
export function withStyle(settings: BeatSettings, name: string): BeatSettings {
  const style = BEAT_STYLES.find((s) => s.name === name);
  if (!style) return settings;
  const { name: _, ...chosen } = style;
  const next = { ...settings, ...chosen };
  for (const extra of EXTRAS) {
    if (chosen[extra] === undefined && settings[extra] !== undefined) next[extra] = 0;
  }
  return next;
}

/** The style the settings are exactly on, if any. */
export const styleOf = (settings: BeatSettings) =>
  BEAT_STYLES.find((s) => JSON.stringify(withStyle(settings, s.name)) === JSON.stringify(settings))?.name;

/**
 * Our own grooves, three across by three up, from the bottom left. A digit is
 * how much a step belongs to the groove: 9 is its backbone, a dot never plays.
 */
const MAP: Record<"kick" | "snare" | "hat", string>[][] = [
  // Laid back.
  [
    { kick: "9.......6.......", snare: "........9.......", hat: "7...5...7...5..." },
    { kick: "9......5..6.....", snare: "....9.......9..3", hat: "7.3.6.3.7.3.6.3." },
    { kick: "9..5......6..4..", snare: ".......9.....4..", hat: "6..5..6..5..6..." },
  ],
  // Walking.
  [
    { kick: "9.......9.....3.", snare: "....9.......9...", hat: "8.6.7.6.8.6.7.6." },
    { kick: "9.....6.8.6...3.", snare: "....9..3....9.4.", hat: "8.6.7.627.6.7.62" },
    { kick: "9..6..5...8..4..", snare: "....9..5.3..9..5", hat: "7.57.57.57.57.6." },
  ],
  // Driving.
  [
    { kick: "9...9...9...9...", snare: "....8.......8..4", hat: "7593759375937594" },
    { kick: "9...9..48...9.5.", snare: "....9..4.4..9.53", hat: "8495849584958496" },
    { kick: "9..75...8.7..6..", snare: "....9.6..6.49..6", hat: "8758575875857586" },
  ],
];

/** The other drums: a steady and a broken line each, blended across the map. */
const OTHERS = {
  openHat: ["..8...8...8...8.", "......7...5....8"],
  clap: ["....9.......9...", "....9.....5.9..6"],
  lowTom: [".............5.8", "..........6..7.9"],
  highTom: ["............8.6.", "...........8.6.."],
  cymbal: ["9...............", "9.........5....."],
};

/** The map's likelihood of a step, 0 to 9, between its grooves. */
function level(lane: Lane, x: number, y: number, step: number) {
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  if (lane !== "kick" && lane !== "snare" && lane !== "hat") {
    const [steady, broken] = OTHERS[lane].map((line) => Number(line[step % 16]) || 0);
    return mix(steady as number, broken as number, x);
  }
  const at = (column: number, row: number) => Number(MAP[row]?.[column]?.[lane][step % 16]) || 0;
  const column = Math.min(1, Math.floor(x * 2));
  const row = Math.min(1, Math.floor(y * 2));
  const across = x * 2 - column;
  const up = y * 2 - row;
  return mix(
    mix(at(column, row), at(column + 1, row), across),
    mix(at(column, row + 1), at(column + 1, row + 1), across),
    up,
  );
}

/** A number from -1 to 1 that is always the same for the same inputs. */
function stray(...values: number[]) {
  let hash = 0x811c9dc5;
  for (const value of values) {
    hash = Math.imul(hash ^ value, 0x01000193);
    hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d);
    hash ^= hash >>> 13;
  }
  return ((hash >>> 0) / 0xffffffff) * 2 - 1;
}

/** Fills and crashes mark the ends and starts of phrases rather than every bar. */
function sounds(lane: Lane, bar: number, bars: number) {
  if (lane === "cymbal") return bar % 4 === 0;
  if (lane === "lowTom" || lane === "highTom") return bar % 4 === 3 || bar === bars - 1;
  return true;
}

/** One lane's notes for `bars` bars of `steps` steps. */
export function beatNotes(settings: BeatSettings, lane: Lane, bars: number, steps: number): Note[] {
  const salt = BEAT_LANES.findIndex((l) => l.lane === lane);
  const { pitch, setting } = BEAT_LANES[salt] as (typeof BEAT_LANES)[number];
  const amount = settings[setting] ?? 0;
  const notes: Note[] = [];
  for (let bar = 0; bar < bars; bar++) {
    if (!sounds(lane, bar, bars)) continue;
    for (let step = 0; step < steps; step++) {
      const noise = settings.variation * 4 * stray(settings.seed, bar, salt, step);
      const likely = Math.min(9, level(lane, settings.x, settings.y, step) + noise);
      if (likely <= 9 * (1 - amount) + 1e-9) continue;
      const velocity = Math.round((0.35 + (0.6 * likely) / 9) * 100) / 100;
      notes.push({ step: bar * steps + step, length: 1, pitch, velocity });
    }
  }
  return notes;
}

const same = (a: Note[], b: Note[]) => JSON.stringify(a) === JSON.stringify(b);

/** Whether the map writes this instrument's row. */
export const isBeatRow = (part: Part) =>
  part.instrument.type === "drum" &&
  BEAT_LANES.some((l) => part.instrument.type === "drum" && l.voice === part.instrument.voice);

/**
 * The pattern's beat rows as they were in `before`: rows the map added go, and
 * rows protected since are left as they are.
 */
export function restoreBeat(pattern: Pattern, before: Part[]): Pattern {
  const voiceOf = (p: Part) => (p.instrument.type === "drum" ? p.instrument.voice : null);
  const parts = pattern.parts.flatMap((part) => {
    if (!isBeatRow(part) || part.locked) return [part];
    const was = before.find((p) => voiceOf(p) === voiceOf(part));
    return was ? [{ ...part, notes: was.notes }] : [];
  });
  return { ...pattern, parts };
}

/**
 * The pattern with its drum steps written from the map, adding drums it needs. The same pattern when nothing changes.
 */
export function writeBeat(pattern: Pattern, settings: BeatSettings, beatsPerBar: number): Pattern {
  const parts: Part[] = [...pattern.parts];
  let changed = false;
  for (const { lane, setting, voice, name } of BEAT_LANES) {
    if (settings[setting] === undefined) continue;
    const notes = beatNotes(settings, lane, pattern.bars, beatsPerBar * 4);
    const at = parts.findIndex((p) => p.instrument.type === "drum" && p.instrument.voice === voice);
    const part = parts[at];
    // A drum that was never there is only added once it has something to play.
    if (!part && notes.length === 0 && (EXTRAS as readonly string[]).includes(setting)) continue;
    if (!part) parts.push({ name, instrument: { type: "drum", voice }, notes });
    else if (part.locked) continue;
    else if (!same(part.notes, notes)) parts[at] = { ...part, notes };
    else continue;
    changed = true;
  }
  return changed ? { ...pattern, parts } : pattern;
}
