// What right-clicking the timeline offers.
import type { MenuEntry } from "../../design-system/ContextMenu.tsx";
import type { Song } from "../../generated/Song.ts";
import { useStore } from "../../lib/store.ts";
import { NO_FILTERS, useLibrary } from "../library/store.ts";
import { addTrack, changeTrack, findClip, MAX_TRACKS } from "./edit.ts";
import { openClip } from "./openClip.ts";
import { splitFrame, useMusic } from "./store.ts";

async function playFrom(frames: number) {
  await useMusic.getState().seek(frames);
  await useMusic.getState().play();
}

function showInLibrary(assetId: string) {
  const library = useLibrary.getState();
  library.filter(NO_FILTERS);
  library.select(assetId);
  useStore.getState().show("Library");
}

export function clipMenu(song: Song, id: string): MenuEntry[] {
  const found = findClip(song, id);
  if (!found) return [];
  const { clip } = found;
  const { edit, duplicate, split, remove, set } = useMusic.getState();
  const pattern = clip.source.kind === "pattern";
  const asset = useLibrary.getState().library.assets.find((a) => !pattern && a.id === clip.source.id);
  const at = splitFrame();
  const end = clip.start + clip.length;
  return [
    {
      label: pattern ? "Edit pattern" : "Edit sound",
      keys: "Enter",
      disabled: !pattern && (!asset || asset.missing),
      run: () => openClip(id),
    },
    { label: "Play from here", run: () => playFrom(clip.start) },
    { label: "Loop this clip", run: () => edit((s) => ({ ...s, loopRegion: [clip.start, end] })) },
    "separator",
    { label: "Duplicate", keys: "Ctrl+D", run: () => duplicate() },
    {
      label: "Split at playhead",
      keys: "S",
      disabled: at <= clip.start || at >= end,
      detail: "Put the playhead inside the clip first.",
      run: () => split(),
    },
    ...(asset ? [{ label: "Show in library", run: () => showInLibrary(asset.id) }] : []),
    "separator",
    {
      label: "Delete clip",
      keys: "Del",
      run: async () => {
        set({ clipId: id });
        await remove();
      },
    },
  ];
}

const newTrack = (song: Song): MenuEntry => ({
  label: "Add track",
  disabled: song.tracks.length >= MAX_TRACKS,
  run: () => useMusic.getState().edit((s) => addTrack(s)),
});

export function trackMenu(song: Song, id: string): MenuEntry[] {
  const row = song.tracks.findIndex((t) => t.id === id);
  const track = song.tracks[row];
  if (!track) return [];
  const { edit } = useMusic.getState();
  const change = (changes: Parameters<typeof changeTrack>[2]) => edit((s) => changeTrack(s, id, changes));
  const move = (by: number) =>
    edit((s) => {
      const from = s.tracks.findIndex((t) => t.id === id);
      const tracks = [...s.tracks];
      const [moved] = tracks.splice(from, 1);
      if (!moved) return s;
      tracks.splice(from + by, 0, moved);
      return { ...s, tracks };
    });
  return [
    {
      label: "Rename track",
      run: () => {
        const name = document.querySelector<HTMLInputElement>(`[data-track-name="${CSS.escape(id)}"]`);
        name?.focus();
        name?.select();
      },
    },
    { label: track.mute ? "Unmute" : "Mute", run: () => change({ mute: !track.mute }) },
    { label: track.solo ? "Stop soloing" : "Solo", run: () => change({ solo: !track.solo }) },
    {
      label: "Reset volume and pan",
      disabled: track.gainDb === 0 && track.pan === 0,
      run: () => change({ gainDb: 0, pan: 0 }),
    },
    "separator",
    { label: "Move track up", disabled: row === 0, run: () => move(-1) },
    { label: "Move track down", disabled: row === song.tracks.length - 1, run: () => move(1) },
    newTrack(song),
    "separator",
    {
      label: "Delete track",
      detail: "Ctrl+Z brings it back.",
      run: () => edit((s) => ({ ...s, tracks: s.tracks.filter((t) => t.id !== id) })),
    },
  ];
}

/** An empty stretch of a lane, or the ruler: `frames` is where was clicked. */
export function timeMenu(song: Song, frames: number): MenuEntry[] {
  const { seek, edit } = useMusic.getState();
  return [
    { label: "Play from here", run: () => playFrom(frames) },
    { label: "Move playhead here", run: () => seek(frames) },
    {
      label: "Clear loop",
      disabled: !song.loopRegion,
      run: () => edit((s) => ({ ...s, loopRegion: null })),
    },
    "separator",
    newTrack(song),
  ];
}
