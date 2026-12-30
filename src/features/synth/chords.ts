import type { Chord } from "../../generated/Chord.ts";
import type { ChordKind } from "../../generated/ChordKind.ts";
import type { Scale } from "../../generated/Scale.ts";
import { PITCH_NAMES, SCALES } from "../music/edit.ts";

export const KINDS: [ChordKind, string][] = [
  ["triad", "Triad"],
  ["seventh", "Seventh"],
  ["ninth", "Ninth"],
  ["sus", "Suspended"],
];

/** Chords need seven steps, so the pentatonic scales borrow their full ones. */
function steps(scale: Scale) {
  const full = scale === "majorPentatonic" ? "major" : scale === "minorPentatonic" ? "minor" : scale;
  return SCALES[full].steps;
}

/** What a musician would call it, such as "Am7" or "Fsus4". */
export function chordName(key: number, scale: Scale, { degree, kind }: Chord) {
  const scaleSteps = steps(scale);
  const root = scaleSteps[degree % 7] ?? 0;
  const above = (tone: number) => ((scaleSteps[(degree + tone) % 7] ?? 0) - root + 12) % 12;
  const name = PITCH_NAMES[(key + root) % 12] ?? "";
  if (kind === "sus") return `${name}${above(3) === 6 ? "sus♯4" : "sus4"}`;
  const minor = above(2) === 3;
  const flatFive = above(4) === 6;
  if (kind === "triad") return `${name}${minor ? (flatFive ? "dim" : "m") : ""}`;
  const major = above(6) === 11;
  const number = kind === "seventh" ? "7" : "9";
  // A ninth a semitone above the root is named apart.
  const ninth = kind === "ninth" && above(8) === 1 ? "(♭9)" : "";
  const shown = ninth ? "7" : number;
  if (minor)
    return `${name}m${major ? "(maj" : ""}${shown}${major ? ")" : ""}${flatFive ? "♭5" : ""}${ninth}`;
  return `${name}${major ? "maj" : ""}${shown}${ninth}`;
}
