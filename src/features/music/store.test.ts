import { mockIPC } from "@tauri-apps/api/mocks";
import { expect, test, vi } from "vitest";
import type { AppState } from "../../generated/AppState.ts";
import type { Song } from "../../generated/Song.ts";
import { useStore } from "../../lib/store.ts";
import { useTransport } from "../../lib/transport.ts";
import { audition, useMusic } from "./store.ts";

const song: Song = {
  tempo: 120,
  beatsPerBar: 4,
  key: 0,
  scale: "minor",
  masterDb: 0,
  loopRegion: null,
  patterns: [],
  tracks: [
    {
      id: "t",
      name: "T",
      color: "#fff",
      gainDb: 0,
      pan: 0,
      mute: false,
      solo: false,
      clips: [
        {
          id: "c",
          source: { kind: "asset", id: "a" },
          start: 0,
          sourceIn: 0,
          length: 48_000,
          gainDb: 0,
          fadeIn: 0,
          fadeOut: 0,
        },
      ],
    },
  ],
};

test("quick changes are heard before they are saved and share replays", async () => {
  const played: number[] = [];
  const saved: number[] = [];
  const finish: (() => void)[] = [];
  const wait = () => new Promise<null>((resolve) => finish.push(() => resolve(null)));
  mockIPC((command, args) => {
    const sent = (args as { song?: Song; target?: { song: Song } }) ?? {};
    if (command === "play") {
      played.push(sent.target?.song.masterDb ?? Number.NaN);
      return wait();
    }
    if (command === "save_song") {
      saved.push(sent.song?.masterDb ?? Number.NaN);
      return wait().then(() => sent.song);
    }
    return null;
  });
  useStore.setState({ app: { projectSession: "s" } as AppState });
  useTransport.setState({
    loaded: "song",
    state: { status: "playing", positionSecs: 0, durationSecs: 1, looping: false, error: null },
  });
  useMusic.setState({ song, view: "arrange" });

  const edits = [1, 2, 3, 4, 5].map((db) => useMusic.getState().edit((s) => ({ ...s, masterDb: -db })));
  // Heard before anything is on disk.
  await vi.waitFor(() => expect(played.length).toBe(1));

  let settled = false;
  const done = Promise.all(edits).then(() => {
    settled = true;
  });
  while (!settled) {
    finish.shift()?.();
    await new Promise((resolve) => setTimeout(resolve));
  }
  await done;
  // One replay for the first change, one for all those made while it rendered.
  expect(played).toEqual([-1, -5]);
  expect(saved).toEqual([-1, -2, -3, -4, -5]);
});

test("a placed note is heard, unless something is already playing", async () => {
  const played: string[] = [];
  mockIPC((command, args) => {
    if (command === "play") played.push((args as { target: { pattern: { id: string } } }).target.pattern.id);
    return null;
  });
  useMusic.setState({ song });
  const stopped = { ...useTransport.getState().state, status: "stopped" as const };
  useTransport.setState({ state: stopped, loaded: null });
  const snare = { type: "drum" as const, voice: "snare" as const };
  audition(snare, 60, 0.8);
  await vi.waitFor(() => expect(useTransport.getState().loaded).toBe("audition"));
  // Over its own tail is fine; over a looping pattern or the song is not.
  useTransport.setState({ state: { ...stopped, status: "playing" } });
  audition(snare, 60, 0.8);
  useTransport.setState({ loaded: "pattern:p" });
  audition(snare, 60, 0.8);
  expect(played).toEqual(["audition", "audition"]);
});
