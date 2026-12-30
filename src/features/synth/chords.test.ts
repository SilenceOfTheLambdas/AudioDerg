import { describe, expect, it } from "vitest";
import { chordName } from "./chords.ts";

describe("chord names", () => {
  const major = (degree: number, kind: "triad" | "seventh" | "ninth" | "sus") =>
    chordName(0, "major", { degree, kind });

  it("follows the steps of the scale", () => {
    expect([0, 1, 2, 3, 4, 5, 6].map((d) => major(d, "triad"))).toEqual([
      "C",
      "Dm",
      "Em",
      "F",
      "G",
      "Am",
      "Bdim",
    ]);
    expect(major(0, "seventh")).toBe("Cmaj7");
    expect(major(4, "seventh")).toBe("G7");
    expect(major(6, "seventh")).toBe("Bm7♭5");
    expect(major(1, "ninth")).toBe("Dm9");
    expect(major(2, "ninth")).toBe("Em7(♭9)");
    expect(major(3, "sus")).toBe("Fsus♯4");
    expect(major(4, "sus")).toBe("Gsus4");
  });

  it("uses the full scale for a pentatonic one", () => {
    expect(chordName(9, "minorPentatonic", { degree: 1, kind: "triad" })).toBe("Bdim");
  });
});
