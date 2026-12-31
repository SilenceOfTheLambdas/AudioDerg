import { describe, expect, it } from "vitest";
import { copyBar, inKey, pasteBar, putNotes, repeatBar, shapeAt, suggest, up } from "./melody.ts";

const cMinor = { key: 0, scale: "minor" as const };
const note = (step: number, length: number, pitch = 60) => ({ step, length, pitch, velocity: 0.8 });

describe("melody", () => {
  it("keeps chords in the key", () => {
    expect(up(cMinor, 60, 2)).toBe(63);
    expect(up(cMinor, 60, -1)).toBe(58);
    expect(shapeAt(cMinor, 60, "chord")).toEqual([60, 63, 67]);
    expect(shapeAt(cMinor, 60, "octave")).toEqual([60, 72]);
    expect(shapeAt({ key: 2, scale: "majorPentatonic" }, 62, "octave")).toEqual([62, 74]);
  });

  it("lets a new note win where two meet at one pitch", () => {
    const before = [note(0, 4), note(4, 2), note(2, 2, 64)];
    expect(putNotes(before, [note(2, 4)])).toEqual([note(0, 2), note(2, 2, 64), note(2, 4)]);
  });

  it("copies, pastes and repeats a bar", () => {
    const notes = [note(1, 1), note(17, 2, 64)];
    expect(copyBar(notes, 1, 16)).toEqual([note(1, 2, 64)]);
    expect(pasteBar(notes, copyBar(notes, 1, 16), 0, 16)).toEqual([note(17, 2, 64), note(1, 2, 64)]);
    expect(repeatBar(notes, 0, 3, 16).map((n) => n.step)).toEqual([1, 17, 33]);
  });

  it("suggests the same tune for a seed, in key, ending at home", () => {
    for (const role of ["tune", "bass", "chords"] as const) {
      for (let seed = 1; seed <= 20; seed++) {
        const notes = suggest(cMinor, role, 4, 16, seed);
        expect(notes).toEqual(suggest(cMinor, role, 4, 16, seed));
        expect(notes.every((n) => inKey(cMinor, n.pitch))).toBe(true);
        expect(notes.every((n) => n.step + n.length <= 64 && n.length > 0)).toBe(true);
        if (role !== "chords") expect(notes.at(-1)?.pitch).toBe(role === "bass" ? 36 : 60);
      }
    }
    expect(suggest(cMinor, "tune", 4, 16, 1)).not.toEqual(suggest(cMinor, "tune", 4, 16, 2));
  });
});
