// Carrying a sound from the library panel to the timeline. Pointer events
// rather than HTML drag and drop, which the window's file drop takes over.
import type { PointerEvent as ReactPointerEvent } from "react";
import { create } from "zustand";
import { startDrag } from "../../lib/drag.ts";
import { RATE } from "../../lib/format.ts";
import { projectSession } from "../../lib/store.ts";
import {
  addTrack,
  fits,
  freeStart,
  MAX_SONG_FRAMES,
  newId,
  placeClip,
  snapMove,
  snapTo,
} from "../music/edit.ts";
import { useMusic } from "../music/store.ts";
import { useLibrary } from "./store.ts";

/** A sound from the panel: one of the project's, or a built-in not yet copied in. */
export type Carried = { kind: "asset" | "builtin"; id: string; name: string; frames: number };

/** Where it would land. No track means a new one. */
export type Landing = { trackId: string | null; start: number; length: number; free: boolean };

type Carry = { carried: Carried | null; x: number; y: number; landing: Landing | null };

const EMPTY: Carry = { carried: null, x: 0, y: 0, landing: null };
export const useCarry = create<Carry>(() => EMPTY);

/** How near, in pixels, a clip edge pulls the sound to it. */
const PULL = 10;

/** The place under the pointer: a track's lane, the space for a new one, or none. */
function landingAt(x: number, y: number, frames: number, exact: boolean): Landing | null {
  const lane = document.elementFromPoint?.(x, y)?.closest<HTMLElement>("[data-lane]");
  const { song, snap, zoom } = useMusic.getState();
  if (!lane || !song) return null;
  const id = lane.dataset.lane;
  const track = song.tracks.find((t) => t.id === id);
  // Nothing to measure from in an empty arrangement: it starts at the start.
  if (id === "empty") return { trackId: null, start: 0, length: frames, free: true };
  const raw = Math.max(0, Math.round(((x - lane.getBoundingClientRect().left) / zoom) * RATE));
  if (!track) {
    const start = exact ? raw : snapTo(song, snap, raw);
    return { trackId: null, start, length: frames, free: start + frames <= MAX_SONG_FRAMES };
  }
  // Not on the track yet, so it has no old place to snap back to.
  const clip = {
    id: "carried",
    source: { kind: "asset" as const, id: "" },
    start: -1,
    sourceIn: 0,
    length: frames,
    gainDb: 0,
    fadeIn: 0,
    fadeOut: 0,
  };
  const start = exact ? raw : snapMove(song, snap, track, clip, raw, (PULL / zoom) * RATE);
  return { trackId: track.id, start, length: frames, free: fits(track, { ...clip, start }) };
}

/** Put a sound on the arrangement, copying a built-in into the project first. */
export async function place(item: Carried, at: { trackId: string | null; start?: number }) {
  const session = projectSession();
  const asset =
    item.kind === "asset"
      ? useLibrary.getState().library.assets.find((a) => a.id === item.id)
      : await useLibrary.getState().addBuiltin(item.id);
  if (!asset || session !== projectSession()) return;
  const clipId = newId();
  const added = newId();
  const trackId = at.trackId ?? added;
  await useMusic.getState().edit((song) => {
    const next = at.trackId ? song : addTrack(song, asset.name, added);
    const track = next.tracks.find((t) => t.id === trackId);
    if (!track) return song;
    // Without a place of its own, it goes at the playhead or after it.
    const { cursor, snap } = useMusic.getState();
    const start = at.start ?? freeStart(track, snapTo(next, snap, cursor), asset.frames);
    // A built-in may ring longer than expected: stop at the next clip.
    const after = track.clips.filter((c) => c.start >= start).map((c) => c.start);
    const clip = {
      id: clipId,
      source: { kind: "asset" as const, id: asset.id },
      start,
      sourceIn: 0,
      length: Math.min(asset.frames, Math.min(MAX_SONG_FRAMES, ...after) - start),
      gainDb: 0,
      fadeIn: 0,
      fadeOut: 0,
    };
    const placed = placeClip(next, trackId, clip);
    // No room: leave the arrangement, and any new track, as they were.
    return placed === next ? song : placed;
  });
  if (useMusic.getState().song?.tracks.some((t) => t.clips.some((c) => c.id === clipId))) {
    useMusic.getState().set({ clipId, trackId });
  }
}

/** Follow a press on a panel row. A plain click is left to the row. */
export function carry(event: ReactPointerEvent, item: Carried, dragged: () => void) {
  const scroller = document.querySelector<HTMLElement>("[data-timeline]");
  const inset = scroller?.querySelector("[data-headers]")?.clientWidth ?? 0;
  startDrag(event, {
    scroller,
    inset,
    move: (_dx, _dy, { x, y, shiftKey }) =>
      useCarry.setState({ carried: item, x, y, landing: landingAt(x, y, item.frames, shiftKey) }),
    drop: (moved) => {
      const { landing } = useCarry.getState();
      useCarry.setState(EMPTY);
      if (!moved) return;
      dragged();
      if (landing?.free) void place(item, landing);
    },
    cancel: () => useCarry.setState(EMPTY),
  });
}
