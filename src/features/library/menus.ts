// What right-clicking a sound offers, and the two questions some of it asks.
import { create } from "zustand";
import type { MenuEntry } from "../../design-system/ContextMenu.tsx";
import type { Asset } from "../../generated/Asset.ts";
import { useStore } from "../../lib/store.ts";
import { useTransport } from "../../lib/transport.ts";
import { playAsset, useEditor } from "../editor/store.ts";
import { useExport } from "../export/store.ts";
import { useMusic } from "../music/store.ts";
import { useSfx } from "../sfx/store.ts";
import { type Carried, place } from "./dragging.ts";
import { NO_FILTERS, useLibrary } from "./store.ts";

/** A sound being renamed or deleted, while the app asks about it. */
export const useAsking = create<{ asking: { about: "name" | "delete"; id: string } | null }>(() => ({
  asking: null,
}));

export function openInEditor(id: string) {
  useEditor.getState().open(id);
  useStore.getState().show("Audio");
}

export async function openBuiltinInSounds(id: string) {
  useStore.getState().show("Sounds");
  useSfx.setState({ designing: false, mode: "graph" });
  await useSfx.getState().startFrom(id);
}

/** Put a sound at the playhead, on the selected track or the first one. */
export async function addToTimeline(item: Carried) {
  useStore.getState().show("Music");
  useMusic.getState().set({ view: "arrange" });
  // Nothing to add to until the arrangement has been read.
  if (!useMusic.getState().song) await useMusic.getState().load();
  const { song, trackId } = useMusic.getState();
  const track = song?.tracks.find((t) => t.id === trackId) ?? song?.tracks[0];
  await place(item, { trackId: track?.id ?? null });
}

export function assetMenu(asset: Asset): MenuEntry[] {
  const { markedIds, update, relink, filter, select } = useLibrary.getState();
  const workspace = useStore.getState().workspace;
  const gone = asset.missing;
  const marked = workspace === "Library" && markedIds.length > 1 && markedIds.includes(asset.id);
  return [
    ...(gone ? [{ label: "Relink file", run: () => relink(asset.id) }] : []),
    { label: "Play", disabled: gone, run: () => playAsset(asset) },
    {
      label: "Add to timeline",
      disabled: gone,
      detail: "At the playhead, on the selected track.",
      run: () => addToTimeline({ kind: "asset", id: asset.id, name: asset.name, frames: asset.frames }),
    },
    "separator",
    ...(asset.request
      ? [{ label: "Open in Sounds", disabled: gone, run: () => useSfx.getState().openAsset(asset) }]
      : []),
    { label: "Edit audio", disabled: gone, run: () => openInEditor(asset.id) },
    {
      label: asset.favourite ? "Remove from favourites" : "Add to favourites",
      run: () => update(asset.id, { favourite: !asset.favourite }),
    },
    { label: "Rename…", run: () => useAsking.setState({ asking: { about: "name", id: asset.id } }) },
    ...(workspace === "Library"
      ? []
      : [
          {
            label: "Show in library",
            run: () => {
              filter(NO_FILTERS);
              select(asset.id);
              useStore.getState().show("Library");
            },
          },
        ]),
    {
      label: marked ? `Export ${markedIds.length} selected…` : "Export…",
      disabled: gone,
      run: () => useExport.getState().open(marked ? markedIds : [asset.id]),
    },
    "separator",
    { label: "Delete…", run: () => useAsking.setState({ asking: { about: "delete", id: asset.id } }) },
  ];
}

export function builtinMenu(item: Carried): MenuEntry[] {
  const open = Boolean(useStore.getState().app?.project);
  const needs = open ? undefined : "Open a project first.";
  return [
    { label: "Play", run: () => useTransport.getState().play({ kind: "preset", id: item.id }) },
    { label: "Add to timeline", disabled: !open, detail: needs, run: () => addToTimeline(item) },
    "separator",
    { label: "Open in Sounds", disabled: !open, detail: needs, run: () => openBuiltinInSounds(item.id) },
    {
      label: "Add to my sounds",
      disabled: !open,
      detail: needs,
      run: async () => {
        const added = await useLibrary.getState().addBuiltin(item.id);
        if (added) useLibrary.getState().select(added.id);
      },
    },
  ];
}
