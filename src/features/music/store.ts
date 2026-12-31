import { create } from "zustand";
import type { ComposeRequest } from "../../generated/ComposeRequest.ts";
import type { Instrument } from "../../generated/Instrument.ts";
import type { Note } from "../../generated/Note.ts";
import type { Part } from "../../generated/Part.ts";
import type { PlayTarget } from "../../generated/PlayTarget.ts";
import type { Song } from "../../generated/Song.ts";
import type { SongInfo } from "../../generated/SongInfo.ts";
import type { SynthPreset } from "../../generated/SynthPreset.ts";
import { RATE } from "../../lib/format.ts";
import { ipc } from "../../lib/ipc.ts";
import { enqueueWrite, flushWrites, guard, projectSession, useStore, waitForWrite } from "../../lib/store.ts";
import { useTransport } from "../../lib/transport.ts";
import type { BeatSettings } from "./beatmap.ts";
import { duplicateClip, newId, newPattern, removeClip, type Snap, songFrames, splitClip } from "./edit.ts";

const HISTORY = 100;
/** Edits with the same tag this close together are one step of undo. */
const MERGE_MS = 800;

type Music = {
  song: Song | null;
  past: Song[];
  future: Song[];
  presets: SynthPreset[];
  info: SongInfo | null;
  view: "arrange" | "patterns";
  snap: Snap;
  /** Pixels per second of the timeline. */
  zoom: number;
  /** The playhead when stopped, in frames. */
  cursor: number;
  trackId: string | null;
  clipId: string | null;
  patternId: string | null;
  part: number;
  /** Which half of a pattern is being edited; unset follows what it holds. */
  tab: "melody" | "drums" | null;
  /** A bar of notes that has been copied. */
  barClip: Note[] | null;
  /** The loop generator is open. */
  composing: boolean;
  /** Where each pattern's beat map was left, until the app closes. */
  beats: Record<string, BeatSettings>;
  /** Each pattern's instruments before the beat map first wrote over them. */
  beatBefore: Record<string, Part[]>;
  load: () => Promise<void>;
  reset: () => void;
  set: (
    changes: Partial<
      Pick<
        Music,
        | "view"
        | "snap"
        | "zoom"
        | "cursor"
        | "trackId"
        | "clipId"
        | "patternId"
        | "part"
        | "tab"
        | "barClip"
        | "composing"
        | "beats"
        | "beatBefore"
      >
    >,
  ) => void;
  edit: (change: (song: Song) => Song, tag?: string) => Promise<void>;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
  compose: (request: ComposeRequest, base: (song: Song) => Song) => Promise<boolean>;
  /** Start playing what is in front, from the playhead. */
  play: () => Promise<void>;
  seek: (frames: number) => Promise<void>;
  addPattern: () => Promise<void>;
  duplicate: () => Promise<void>;
  split: () => Promise<void>;
  remove: () => Promise<void>;
  /** Wait until everything changed is on disk. */
  saved: () => Promise<boolean>;
};

const clean = {
  song: null,
  past: [],
  future: [],
  info: null,
  cursor: 0,
  trackId: null,
  clipId: null,
  patternId: null,
  part: 0,
  tab: null,
  barClip: null,
  composing: false,
  beats: {},
  beatBefore: {},
};

let era = 0;
/** The replay in flight, and whether the song has changed since it began. */
let following: Promise<void> | null = null;
let changed = false;
let lastTag = "";
let lastAt = 0;
let measuring: ReturnType<typeof setTimeout> | undefined;

/** What the transport is told to play, or null if there is nothing. */
export function musicTarget(): PlayTarget | null {
  const { song, view, patternId } = useMusic.getState();
  if (!song) return null;
  if (view === "arrange") return songFrames(song) > 0 ? { kind: "song", song } : null;
  const pattern = song.patterns.find((p) => p.id === patternId);
  return pattern ? { kind: "pattern", pattern, tempo: song.tempo, beats: song.beatsPerBar } : null;
}

/** Where the engine is, if it is playing the arrangement or this pattern. */
function position(key: string) {
  const { loaded, state } = useTransport.getState();
  return loaded === key && state.status !== "stopped" ? Math.round(state.positionSecs * RATE) : null;
}

/** The pattern id under which a single note is played. */
export const AUDITION = "audition";

/**
 * Play one note as it is placed. A pattern that is looping, or anything else
 * playing, is left alone.
 */
export function audition(instrument: Instrument, pitch: number, velocity: number, length = 2) {
  const { song } = useMusic.getState();
  const { state, loaded, play } = useTransport.getState();
  if (!song || (state.status === "playing" && loaded !== AUDITION)) return;
  const note = { step: 0, length, pitch, velocity };
  const part = { name: "Note", instrument, notes: [note] };
  const pattern = { id: AUDITION, name: "Note", bars: 1, swing: 0, parts: [part] };
  void play({ kind: "pattern", pattern, tempo: song.tempo, beats: song.beatsPerBar });
}

/** Where "split" cuts: the playhead, moving or not. */
export const splitFrame = () => position("song") ?? useMusic.getState().cursor;

export const useMusic = create<Music>((set, get) => {
  /** Play what is in front. `keep` swaps it in without losing the beat. */
  async function start(from: number, keep = false) {
    const target = musicTarget();
    const { song } = get();
    if (!target || !song) return;
    const transport = useTransport.getState();
    if (target.kind === "song") {
      const inside = from < songFrames(song) ? from : 0;
      const cycle = song.loopRegion ?? undefined;
      await transport.play(target, { from: inside, ...(cycle && { cycle }), keep });
    } else {
      // A pattern always goes round, so it can be built up by ear.
      await transport.play(target, { repeat: true, keep });
    }
  }

  async function replay() {
    const target = musicTarget();
    const { state, loaded, stop } = useTransport.getState();
    const pattern = loaded?.startsWith("pattern:") ?? false;
    if (get().view === "patterns" ? !pattern : loaded !== "song") return;
    // Resuming would play what it was before the change.
    if (state.status === "paused") return stop();
    if (state.status !== "playing") return;
    // Everything that was playing has been removed.
    if (!target) return stop();
    // From the top of the range: `keep` supplies the position.
    await start(0, true);
  }

  /**
   * After a change: what is playing carries on, with the new sound. Changes
   * made while one replay renders share the next, so they never queue up.
   */
  function follow() {
    changed = true;
    following ??= (async () => {
      try {
        while (changed) {
          changed = false;
          await replay();
        }
      } finally {
        following = null;
      }
    })();
    return following;
  }

  function measure() {
    clearTimeout(measuring);
    measuring = setTimeout(() => {
      const { song } = get();
      if (!song) return;
      void guard(async () => {
        const info = await ipc.songInfo(song);
        if (get().song === song) set({ info });
      });
    }, 250);
  }

  /** Keep the latest draft visible on failure so Save Project can retry it. */
  async function commit(next: Song) {
    const from = era;
    set({ song: next });
    const write = enqueueWrite(
      "song",
      async (session) => {
        if (from !== era) return;
        const stored = await ipc.saveSong(next, session);
        if (from === era && session === projectSession() && get().song === next) set({ song: stored });
      },
      true,
    );
    // Heard without waiting for the disk.
    const heard = follow();
    if ((await write) && from === era) measure();
    await heard;
  }

  return {
    ...clean,
    presets: [],
    view: "arrange",
    snap: "beat",
    zoom: 60,
    set: (changes) => {
      const before = get().patternId;
      set(changes);
      // The loop moves on to whichever pattern is being worked on.
      if (get().patternId !== before) void follow();
    },
    load: async () => {
      const from = era;
      const session = projectSession();
      if (!session || !(await waitForWrite("song")) || from !== era) return;
      const before = get().song;
      await guard(async () => {
        const [song, presets] = await Promise.all([ipc.song(), ipc.instruments()]);
        if (session !== projectSession() || from !== era || get().song !== before) return;
        // Something outside the studio, such as deleting a sound, changed it.
        const changed = JSON.stringify(song) !== JSON.stringify(get().song);
        set({ presets, ...(changed && { song, past: [], future: [] }) });
        if (!song.patterns.some((p) => p.id === get().patternId)) {
          set({ patternId: song.patterns[0]?.id ?? null, part: 0 });
        }
        measure();
      });
    },
    reset: () => {
      era++;
      lastTag = "";
      clearTimeout(measuring);
      set(clean);
    },
    edit: async (change, tag = "") => {
      const { song, past } = get();
      if (!song) return;
      const next = change(song);
      if (next === song) return;
      const now = Date.now();
      // One drag is one step, however long it rests.
      const merge = tag !== "" && tag === lastTag && (tag.startsWith("drag:") || now - lastAt < MERGE_MS);
      lastTag = tag;
      lastAt = now;
      set({ past: merge ? past : [...past, song].slice(-HISTORY), future: [] });
      await commit(next);
    },
    undo: async () => {
      const { song, past, future } = get();
      const previous = past.at(-1);
      if (!song || !previous) return;
      lastTag = "";
      set({ past: past.slice(0, -1), future: [song, ...future] });
      await commit(previous);
    },
    redo: async () => {
      const { song, past, future } = get();
      const [next, ...rest] = future;
      if (!song || !next) return;
      lastTag = "";
      set({ past: [...past, song], future: rest });
      await commit(next);
    },
    compose: async (request, base) => {
      const { song } = get();
      if (!song) return false;
      return guard(async () => {
        const from = era;
        const next = await ipc.composeLoop(base(song), request);
        if (from !== era || get().song !== song || useStore.getState().switching) return;
        const added = next.patterns[song.patterns.length]?.id ?? null;
        await get().edit(() => next);
        if (from !== era) return;
        set({ patternId: added ?? get().patternId, part: 0, cursor: next.loopRegion?.[0] ?? 0 });
      });
    },
    play: () => start(get().cursor),
    seek: async (frames) => {
      set({ cursor: Math.max(0, Math.round(frames)) });
      const target = musicTarget();
      const { state, loaded } = useTransport.getState();
      if (target?.kind === "song" && loaded === "song" && state.status !== "stopped") {
        await start(get().cursor);
      }
    },
    addPattern: async () => {
      const { song } = get();
      if (!song) return;
      const pattern = newPattern(song);
      set({ patternId: pattern.id, part: 0, tab: null, view: "patterns" });
      await get().edit((s) => ({ ...s, patterns: [...s.patterns, pattern] }));
    },
    duplicate: async () => {
      const { clipId } = get();
      if (!clipId) return;
      const copy = newId();
      await get().edit((s) => duplicateClip(s, clipId, copy));
      set({ clipId: copy });
    },
    split: async () => {
      const { clipId } = get();
      if (!clipId) return;
      const at = splitFrame();
      await get().edit((s) => splitClip(s, clipId, at));
    },
    remove: async () => {
      const { clipId } = get();
      if (!clipId) return;
      set({ clipId: null });
      await get().edit((s) => removeClip(s, clipId));
    },
    saved: () => flushWrites(),
  };
});
