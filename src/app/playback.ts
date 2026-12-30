import { playAsset, useEditor } from "../features/editor/store.ts";
import { selectedAsset, useLibrary } from "../features/library/store.ts";
import { musicTarget, useMusic } from "../features/music/store.ts";
import { useSfx } from "../features/sfx/store.ts";
import { useFamily } from "../features/synth/family.ts";
import { useSynth } from "../features/synth/store.ts";
import { useStore } from "../lib/store.ts";
import { useTransport } from "../lib/transport.ts";

/** What Play would play right now: depends on the workspace in front. */
export function current(): (() => Promise<void>) | null {
  const { workspace } = useStore.getState();
  const library = useLibrary.getState();
  if (workspace === "Music Studio") {
    return musicTarget() ? () => useMusic.getState().play() : null;
  }
  if (workspace === "Synth Studio") {
    const family = useFamily.getState();
    if (family.designing) return family.preview ? family.play : null;
    return useSynth.getState().scene ? () => useSynth.getState().play() : null;
  }
  if (workspace === "Audio Editor") {
    const { assetId, cursor, selection } = useEditor.getState();
    const asset = library.library.assets.find((a) => a.id === assetId && !a.missing);
    return asset ? () => playAsset(asset, cursor, selection) : null;
  }
  const selected = selectedAsset(library);
  const sound = selected && !selected.missing ? () => playAsset(selected) : null;
  const variation = useSfx.getState().generation ? () => useSfx.getState().play() : null;
  return workspace === "Sound FX Studio" ? variation : (sound ?? variation);
}

export async function togglePlay() {
  const transport = useTransport.getState();
  if (transport.state.status === "playing") await transport.pause();
  else if (transport.state.status === "paused") await transport.resume();
  else await current()?.();
}
