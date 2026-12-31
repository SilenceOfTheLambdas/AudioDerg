import { playAsset, useEditor } from "../features/editor/store.ts";
import { selectedAsset, useLibrary } from "../features/library/store.ts";
import { musicTarget, useMusic } from "../features/music/store.ts";
import { useSfx } from "../features/sfx/store.ts";
import { useFamily } from "../features/synth/family.ts";
import { useSynth } from "../features/synth/store.ts";
import { useStore } from "../lib/store.ts";
import { targetKey, useTransport } from "../lib/transport.ts";

/** Something Play can start, and the key the transport knows it by. */
type Playable = { key: string; play: () => Promise<void> };

/** What Play would play right now: depends on the workspace in front. */
export function current(): Playable | null {
  const { workspace } = useStore.getState();
  const library = useLibrary.getState();
  if (workspace === "Music") {
    const target = musicTarget();
    return target && { key: targetKey(target), play: () => useMusic.getState().play() };
  }
  if (workspace === "Ambience")
    return useSynth.getState().scene ? { key: "scene", play: () => useSynth.getState().play() } : null;
  if (workspace === "Sounds" && useSfx.getState().designing) {
    const { preview, play } = useFamily.getState();
    return preview && { key: `variation:${preview.id}:0`, play };
  }
  if (workspace === "Audio") {
    const { assetId, cursor, selection } = useEditor.getState();
    const asset = library.library.assets.find((a) => a.id === assetId && !a.missing);
    return asset ? { key: `asset:${asset.id}`, play: () => playAsset(asset, cursor, selection) } : null;
  }
  const selected = selectedAsset(library);
  const sound =
    selected && !selected.missing ? { key: `asset:${selected.id}`, play: () => playAsset(selected) } : null;
  const { generation, selected: index } = useSfx.getState();
  const variation = generation
    ? { key: `variation:${generation.id}:${index}`, play: () => useSfx.getState().play() }
    : null;
  return workspace === "Sounds" ? variation : (sound ?? variation);
}

/** A name for what the transport holds. */
export function playingName(loaded: string | null): string | null {
  if (!loaded) return null;
  if (loaded === "song") return "Arrangement";
  if (loaded === "scene") return "Soundscape";
  if (loaded === "agent") return "Agent’s sound";
  if (loaded === "audition") return "Note";
  const [kind, id = "", index] = loaded.split(":");
  if (kind === "preset") return useSfx.getState().presets.find((p) => p.id === id)?.name ?? null;
  if (kind === "asset") return useLibrary.getState().library.assets.find((a) => a.id === id)?.name ?? null;
  if (kind === "pattern") {
    const pattern = useMusic.getState().song?.patterns.find((p) => p.id === id);
    return pattern ? `Pattern ${pattern.name}` : null;
  }
  if (useFamily.getState().preview?.id === Number(id)) return "Synth design";
  return `Variation ${Number(index) + 1}`;
}

export async function togglePlay() {
  const transport = useTransport.getState();
  const { status } = transport.state;
  // A note just placed is not what Space is about.
  if (status === "playing" && transport.loaded !== "audition") return transport.pause();
  const next = current();
  // Resume only what was paused; having moved on means playing what is here.
  if (status === "paused" && (!next || next.key === transport.loaded)) return transport.resume();
  await next?.play();
}
