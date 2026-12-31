// From a clip to whatever made its sound, and back.
import { useStore } from "../../lib/store.ts";
import { useEditor } from "../editor/store.ts";
import { openInEditor } from "../library/menus.ts";
import { useLibrary } from "../library/store.ts";
import { linkedAsset, useSfx } from "../sfx/store.ts";
import { findClip, makeRoom } from "./edit.ts";
import { type Editing, useEditing } from "./editing.ts";
import { useMusic } from "./store.ts";

/** A pattern opens its editor, a sound made here its graph, anything else the Audio view. */
export async function openClip(clipId: string) {
  const { song, set } = useMusic.getState();
  const found = song && findClip(song, clipId);
  if (!found) return;
  const { track, clip } = found;
  const at = { clipId, trackId: track.id, sourceId: clip.source.id, short: [] };
  set({ clipId, trackId: track.id });
  if (clip.source.kind === "pattern") {
    useEditing.setState({ editing: { ...at, kind: "pattern" } });
    set({ patternId: clip.source.id, part: 0, tab: null, view: "patterns" });
    return;
  }
  const asset = useLibrary.getState().library.assets.find((a) => a.id === clip.source.id);
  if (!asset) return;
  if (!asset.request || asset.missing) {
    useEditing.setState({ editing: { ...at, kind: "audio" } });
    openInEditor(asset.id);
    return;
  }
  useEditing.setState({ editing: { ...at, kind: "sound" } });
  const sounds = useSfx.getState();
  // Already on the canvas, perhaps with changes: show it as it was left.
  if (linkedAsset(sounds)?.id === asset.id && sounds.saved[asset.id] !== undefined) {
    useStore.getState().show("Sounds");
    useSfx.setState({ designing: false });
    await sounds.setMode("graph");
  } else await sounds.openAsset(asset);
}

export function backToTimeline() {
  const { editing } = useEditing.getState();
  if (!editing) return;
  useEditing.setState({ editing: null });
  useMusic.getState().set({ view: "arrange", clipId: editing.clipId, trackId: editing.trackId });
  useStore.getState().show("Music");
  // Once the timeline is drawn, the keyboard carries on from the clip.
  requestAnimationFrame(() =>
    document.querySelector<HTMLElement>(`[data-clip="${CSS.escape(editing.clipId)}"]`)?.focus(),
  );
}

/** Give shortened clips their whole sound, moving what follows along. */
export async function moveFollowing() {
  const { editing } = useEditing.getState();
  const asset = useLibrary.getState().library.assets.find((a) => a.id === editing?.sourceId);
  if (!editing || !asset) return;
  await useMusic.getState().edit((song) => makeRoom(song, editing.short, asset.frames));
  useEditing.setState({ editing: { ...editing, short: [] } });
}

/** The clip being edited, if the view in front still shows its sound. */
export function useInFront(): Editing | null {
  const editing = useEditing((e) => e.editing);
  const workspace = useStore((s) => s.workspace);
  const canvas = useSfx((s) => (s.designing || s.mode !== "graph" ? undefined : linkedAsset(s)?.id));
  const audio = useEditor((e) => e.assetId);
  const pattern = useMusic((m) => (m.view === "patterns" ? m.patternId : null));
  if (!editing) return null;
  const shown = {
    sound: workspace === "Sounds" && canvas === editing.sourceId,
    audio: workspace === "Audio" && audio === editing.sourceId,
    pattern: workspace === "Music" && pattern === editing.sourceId,
  }[editing.kind];
  return shown ? editing : null;
}
