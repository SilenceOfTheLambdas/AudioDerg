import { describe, expect, it } from "vitest";
import type { Pattern } from "../../generated/Pattern.ts";
import {
  BEAT_DEFAULTS,
  BEAT_STYLES,
  beatNotes,
  restoreBeat,
  styleOf,
  withStyle,
  writeBeat,
} from "./beatmap.ts";

const steps = (changes = {}, lane: "kick" | "snare" | "hat" = "hat", bars = 1, perBar = 16) =>
  beatNotes({ ...BEAT_DEFAULTS, ...changes }, lane, bars, perBar).map((n) => n.step);

describe("beat map", () => {
  it("adds hits without moving any as a lane gets denser", () => {
    expect(steps({ hat: 0 })).toEqual([]);
    let fewer: number[] = [];
    for (const hat of [0.2, 0.4, 0.6, 0.8, 1]) {
      const more = steps({ hat });
      expect(more).toEqual(expect.arrayContaining(fewer));
      expect(more.length).toBeGreaterThanOrEqual(fewer.length);
      fewer = more;
    }
    expect(fewer.length).toBeGreaterThan(8);
  });

  it("gives a different groove in each corner, the same every time", () => {
    const corners = [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ].map(([x, y]) => JSON.stringify(["kick", "snare", "hat"].map((l) => steps({ x, y }, l as "kick"))));
    expect(new Set(corners).size).toBe(4);
    expect(steps({ x: 0.3, y: 0.7 })).toEqual(steps({ x: 0.3, y: 0.7 }));
  });

  it("repeats every bar until varied, then by its seed", () => {
    const bars = (changes: object) => {
      const all = steps(changes, "hat", 4);
      return [0, 1, 2, 3].map((b) => all.filter((s) => s >= b * 16 && s < b * 16 + 16).map((s) => s % 16));
    };
    expect(new Set(bars({}).map(String)).size).toBe(1);
    expect(new Set(bars({ variation: 1 }).map(String)).size).toBeGreaterThan(1);
    expect(bars({ variation: 1 })).toEqual(bars({ variation: 1 }));
    expect(bars({ variation: 1, seed: 2 })).not.toEqual(bars({ variation: 1 }));
    // Three beats to the bar stay inside the bar.
    expect(Math.max(...steps({ hat: 1 }, "hat", 2, 12))).toBeLessThan(24);
  });

  it("writes only the three main drums until others are asked for", () => {
    const bass = { name: "Bass", instrument: { type: "synth" as const, patch: {} as never }, notes: [] };
    const pattern: Pattern = { id: "p", name: "A", bars: 1, swing: 0, parts: [bass] };
    const written = writeBeat(pattern, BEAT_DEFAULTS, 4);
    expect(written.parts.map((p) => p.name)).toEqual(["Bass", "Kick", "Snare", "Closed hat"]);
    expect(written.parts[0]).toBe(bass);
    expect(writeBeat(written, BEAT_DEFAULTS, 4)).toBe(written);
  });

  it("leaves a locked row alone, and can put the others back", () => {
    const note = { step: 3, length: 1, pitch: 38, velocity: 0.8 };
    const snare = {
      name: "Snare",
      instrument: { type: "drum" as const, voice: "snare" as const },
      notes: [note],
      locked: true,
    };
    const kick = { name: "Kick", instrument: { type: "drum" as const, voice: "kick" as const }, notes: [] };
    const pattern: Pattern = { id: "p", name: "A", bars: 1, swing: 0, parts: [kick, snare] };
    const written = writeBeat(pattern, BEAT_DEFAULTS, 4);
    expect(written.parts[1]).toBe(snare);
    expect(written.parts[0]?.notes.length).toBeGreaterThan(0);
    expect(written.parts.map((p) => p.name)).toEqual(["Kick", "Snare", "Closed hat"]);
    // The hat row the map added goes again; the kick is as it was.
    expect(restoreBeat(written, pattern.parts)).toEqual(pattern);
  });

  it("adds the other drums from a style, and silences them in one without", () => {
    const empty: Pattern = { id: "p", name: "A", bars: 4, swing: 0, parts: [] };
    const battle = withStyle(BEAT_DEFAULTS, "Battle");
    const loud = writeBeat(empty, battle, 4);
    expect(loud.parts.map((p) => p.name)).toEqual([
      "Kick",
      "Snare",
      "Closed hat",
      "Low tom",
      "High tom",
      "Cymbal",
    ]);
    // The crash opens the phrase and the toms close it.
    const part = (name: string) => loud.parts.find((p) => p.name === name)?.notes.map((n) => n.step) ?? [];
    expect(part("Cymbal").every((step) => step < 16)).toBe(true);
    expect(part("Low tom").every((step) => step >= 48)).toBe(true);
    const gentle = writeBeat(loud, withStyle(battle, "Gentle"), 4);
    expect(gentle.parts.find((p) => p.name === "Cymbal")?.notes).toEqual([]);
    for (const { name } of BEAT_STYLES) expect(styleOf(withStyle(BEAT_DEFAULTS, name))).toBe(name);
  });
});
