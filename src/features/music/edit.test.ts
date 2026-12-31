import { describe, expect, it } from "vitest";
import type { Song } from "../../generated/Song.ts";
import {
  addTrack,
  cycleNote,
  duplicateClip,
  findClip,
  freeStart,
  MAX_SONG_FRAMES,
  makeRoom,
  newPattern,
  placeClip,
  removePattern,
  scalePitches,
  setTempo,
  snapEdge,
  snapMove,
  snapTo,
  splitClip,
  toggleNote,
  trimClip,
} from "./edit.ts";

const clip = (id: string, start: number, length: number) => ({
  id,
  source: { kind: "asset" as const, id: "a" },
  start,
  sourceIn: 0,
  length,
  gainDb: 0,
  fadeIn: 0,
  fadeOut: 0,
});

const empty: Song = {
  tempo: 120,
  beatsPerBar: 4,
  key: 0,
  scale: "minor",
  masterDb: 0,
  loopRegion: null,
  tracks: [],
  patterns: [],
};

function song() {
  let s = addTrack(addTrack(empty, "One", "1"), "Two", "2");
  s = placeClip(s, "1", clip("a", 0, 1000));
  return placeClip(s, "1", clip("b", 2000, 1000));
}

const starts = (s: Song, track = 0) => s.tracks[track]?.clips.map((c) => c.start);

describe("clips", () => {
  it("never overlap on one track", () => {
    const s = song();
    expect(placeClip(s, "1", clip("c", 500, 1000))).toBe(s);
    expect(placeClip(s, "1", clip("c", 1000, 1000))).not.toBe(s);
    expect(freeStart(s.tracks[0] as Song["tracks"][number], 500, 1000)).toBe(1000);
    expect(freeStart(s.tracks[0] as Song["tracks"][number], 500, 1001)).toBe(3000);
  });

  it("move between tracks without leaving a copy", () => {
    const moved = placeClip(song(), "2", clip("a", 0, 1000));
    expect(starts(moved)).toEqual([2000]);
    expect(starts(moved, 1)).toEqual([0]);
  });

  it("duplicate into the next free place", () => {
    expect(starts(duplicateClip(song(), "a", "c"))).toEqual([0, 1000, 2000]);
  });

  it("split into two halves of the same source", () => {
    const s = splitClip(song(), "a", 300, "c");
    expect(findClip(s, "a")?.clip).toMatchObject({ start: 0, length: 300, sourceIn: 0 });
    expect(findClip(s, "c")?.clip).toMatchObject({ start: 300, length: 700, sourceIn: 300 });
    expect(splitClip(song(), "a", 0, "c").tracks[0]?.clips).toHaveLength(2);
  });

  it("trim either edge, keeping the source in place", () => {
    const s = trimClip(song(), "b", "start", 2400);
    expect(findClip(s, "b")?.clip).toMatchObject({ start: 2400, length: 600, sourceIn: 400 });
    // Back out, but not past the start of the source.
    expect(findClip(trimClip(s, "b", "start", 0), "b")?.clip).toMatchObject({ start: 2000, sourceIn: 0 });
    expect(findClip(trimClip(s, "a", "end", 100), "a")?.clip.length).toBe(100);
    expect(trimClip(s, "a", "end", 2500)).toBe(s);
  });
});

it("keeps clips on their beats when the tempo changes", () => {
  let s = addTrack(empty, "One", "1");
  const pattern = { ...clip("p", 96_000, 96_000), source: { kind: "pattern" as const, id: "x" } };
  s = placeClip(s, "1", pattern);
  s = placeClip(s, "1", clip("a", 192_000, 100_000));
  const slow = setTempo(s, 60);
  expect(findClip(slow, "p")?.clip).toMatchObject({ start: 192_000, length: 192_000 });
  // Audio is not stretched.
  expect(findClip(slow, "a")?.clip).toMatchObject({ start: 384_000, length: 100_000 });
  // Going faster must not make neighbours overlap.
  const audio = placeClip(
    placeClip(addTrack(empty, "One", "1"), "1", clip("a", 0, 96_000)),
    "1",
    clip("b", 96_000, 96_000),
  );
  expect(starts(setTempo(audio, 240))).toEqual([0, 96_000]);
});

it("snaps to the grid", () => {
  expect(snapTo(empty, "beat", 25_000)).toBe(24_000);
  expect(snapTo(empty, "bar", 49_000)).toBe(96_000);
  expect(snapTo(empty, "off", 25_000)).toBe(25_000);
});

it("builds patterns and notes", () => {
  const a = newPattern(empty, "1");
  const b = newPattern({ ...empty, patterns: [a] }, "2");
  expect([a.name, b.name]).toEqual(["A", "B"]);
  const note = { step: 0, length: 2, pitch: 60, velocity: 1 };
  expect(toggleNote([], note, true)).toEqual([note]);
  expect(toggleNote([note], { ...note, pitch: 62 }, true)).toHaveLength(2);
  // A drum step has one note whatever its pitch.
  expect(toggleNote([note], { ...note, pitch: 62 }, false)).toEqual([]);
  expect(scalePitches(9, "minorPentatonic", 3).slice(0, 3)).toEqual([57, 60, 62]);
  const withClip = placeClip(addTrack({ ...empty, patterns: [a] }, "One", "1"), "1", {
    ...clip("c", 0, 10),
    source: { kind: "pattern", id: "1" },
  });
  expect(removePattern(withClip, "1").tracks[0]?.clips).toEqual([]);
});

describe("snapping beside other clips", () => {
  // At 120 BPM a beat is 24,000 frames; the first sound ends between two.
  const first = clip("a", 0, 30_000);
  const second = clip("b", 30_000, 30_000);
  const track = {
    id: "t",
    name: "T",
    color: "#fff",
    gainDb: 0,
    pan: 0,
    mute: false,
    solo: false,
    clips: [first, second],
  };
  const song: Song = { ...empty, tracks: [track] };
  const reach = 8_000;

  it("goes back beside a neighbour that ends off the grid", () => {
    for (const raw of [28_000, 30_000, 33_000, 37_000]) {
      expect(snapMove(song, "beat", track, second, raw, reach)).toBe(30_000);
    }
    expect(snapMove(song, "off", track, second, 27_000, reach)).toBe(30_000);
  });

  it("butts up to a neighbour from either side and still follows the grid", () => {
    const loose = clip("c", 200_000, 10_000);
    const wide = { ...track, clips: [clip("d", 100_000, 30_000), loose] };
    expect(snapMove(song, "beat", wide, loose, 132_000, reach)).toBe(130_000);
    expect(snapMove(song, "beat", wide, loose, 91_000, reach)).toBe(90_000);
    expect(snapMove(song, "beat", wide, loose, 170_000, reach)).toBe(168_000);
    // Well inside a long clip is still refused: it stays on the grid.
    const long = { ...track, clips: [clip("e", 100_000, 120_000), loose] };
    expect(snapMove(song, "beat", long, loose, 160_000, reach)).toBe(168_000);
  });

  it("trims an edge up to a neighbour and no further", () => {
    const cut = { ...first, length: 20_000 };
    const wide = { ...track, clips: [cut, second] };
    expect(snapEdge(song, "beat", wide, cut, "end", 29_000, reach)).toBe(30_000);
    expect(snapEdge(song, "beat", wide, cut, "end", 47_000, reach)).toBe(30_000);
    const late = { ...second, start: 40_000, length: 20_000 };
    expect(snapEdge(song, "beat", { ...track, clips: [first, late] }, late, "start", 26_000, reach)).toBe(
      30_000,
    );
  });
});

describe("step settings", () => {
  const note = { step: 0, length: 1, pitch: 60, velocity: 0.8 };

  it("cycles velocity, chance and roll, leaving the defaults unwritten", () => {
    let notes = [note];
    const turn = (mode: "velocity" | "chance" | "roll") => {
      notes = cycleNote(notes, notes[0] as typeof note, mode);
      return notes[0];
    };
    expect([1, 2, 3, 4].map(() => turn("velocity")?.velocity)).toEqual([0.75, 0.5, 0.25, 1]);
    expect([1, 2, 3, 4].map(() => (turn("chance") as { chance?: number }).chance)).toEqual([
      0.75,
      0.5,
      0.25,
      undefined,
    ]);
    expect([1, 2, 3, 4].map(() => (turn("roll") as { roll?: number }).roll)).toEqual([2, 3, 4, undefined]);
    expect(notes[0]).toEqual({ ...note, velocity: 1 });
  });
});

const EMPTY: Song = {
  tempo: 120,
  beatsPerBar: 4,
  masterDb: 0,
  loopRegion: null,
  tracks: [],
  patterns: [],
} as unknown as Song;

describe("making room", () => {
  it("lengthens the short clip and moves what follows only as far as needed", () => {
    const clip = (id: string, start: number, length: number) => ({
      id,
      source: { kind: "asset" as const, id: "a" },
      start,
      sourceIn: 0,
      length,
      gainDb: 0,
      fadeIn: 0,
      fadeOut: 0,
    });
    const song = addTrack(EMPTY, "One", "t");
    const track = song.tracks[0];
    if (!track) throw new Error("no track");
    track.clips = [clip("x", 0, 100), clip("y", 100, 50), clip("z", 400, 50)];
    const roomy = makeRoom(song, ["x"], 180);
    expect(roomy.tracks[0]?.clips.map((c) => [c.start, c.length])).toEqual([
      [0, 180],
      [180, 50],
      [400, 50],
    ]);
    // No room before the end of the song: nothing moves.
    expect(makeRoom(song, ["x"], MAX_SONG_FRAMES).tracks[0]).toBe(track);
  });
});
