import { create } from "zustand";
import type { Asset } from "../../generated/Asset.ts";
import type { GenerateRequest } from "../../generated/GenerateRequest.ts";
import type { Generation } from "../../generated/Generation.ts";
import type { Graph } from "../../generated/Graph.ts";
import type { PresetInfo } from "../../generated/PresetInfo.ts";
import { ipc } from "../../lib/ipc.ts";
import { guard, useStore } from "../../lib/store.ts";
import { useTransport } from "../../lib/transport.ts";
import { useSoundSelection } from "../export/variations.ts";
import { useLibrary } from "../library/store.ts";
import { useEditing } from "../music/editing.ts";
import { useMusic } from "../music/store.ts";
import { removeNode, unjoin } from "./graph.ts";

export const newSeed = () => crypto.getRandomValues(new Uint32Array(1))[0] as number;

const HISTORY = 100;
/** Edits with the same tag this close together are one step of undo. */
const MERGE_MS = 800;
/** After the last edit, how long until the sound is played again. */
const HEAR_MS = 90;
/** The shortest time between swaps into a sound that is playing. */
const SWAP_MS = 100;

export type Form = GenerateRequest & { seedLocked: boolean };

/** What the graph editor edits. */
export type Sound = Pick<GenerateRequest, "presetId" | "durationSecs" | "pitch" | "randomness" | "seed"> & {
  graph: Graph;
  /** Which opening of a sound this is, so that undo knows what Save saves over. */
  doc?: number;
};

/** A sound as kept with the project, with the library sound it belongs to. */
export type Draft = Sound & { asset?: string | null; saved?: string | null };

let docs = 0;

/** Everything about a sound that changes how it is saved. */
export const keyOf = ({ graph, durationSecs, pitch, randomness, seed }: Sound) =>
  JSON.stringify([graph, durationSecs, pitch, randomness, seed]);

/** What is selected in the graph. */
export type Picked = { node: number } | { wire: string } | null;

/** The controls a preset sets, also the values a double-click restores. */
export function presetDefaults(preset: PresetInfo) {
  const { id, durationSecs, intensity, texture, randomness } = preset;
  return {
    presetId: id,
    durationSecs,
    pitch: 0,
    intensity,
    texture,
    randomness,
    layers: null,
    graph: null,
  };
}

type Sfx = {
  /** Designing a riser, sweep or drone, in front of the graph or quick view. */
  designing: boolean;
  presets: PresetInfo[];
  mode: "graph" | "quick";
  form: Form;
  generation: Generation | null;
  selected: number;
  /** The variation pinned as "A" for comparison. */
  pinned: number | null;
  busy: boolean;

  sound: Sound | null;
  past: Sound[];
  future: Sound[];
  picked: Picked;
  /** Goes up when the canvas should show the whole graph again. */
  fit: number;
  /** Play the sound again after each change. */
  autoPlay: boolean;
  /** The library sound each `doc` is saved as. */
  links: Record<number, string>;
  /** Each library sound as it was last opened or saved here. */
  saved: Record<string, string>;
  saving: boolean;

  /** Open a library sound on the canvas, so that Save updates it. */
  openAsset: (asset: Asset) => Promise<void>;
  /** Save over the sound that was opened, or as a new one. */
  save: (asNew: boolean, name: string) => Promise<void>;
  restoreVersion: (id: string, revision: number) => Promise<void>;

  connect: () => Promise<void>;
  /** The studio is on screen. */
  opened: () => Promise<void>;
  setMode: (mode: Sfx["mode"]) => Promise<void>;
  change: (changes: Partial<Form>) => void;
  choosePreset: (id: string) => void;
  generate: () => Promise<void>;
  select: (index: number) => Promise<void>;
  play: () => Promise<void>;
  pin: () => void;
  swap: () => Promise<void>;
  varyAgain: (asset: Asset) => Promise<void>;

  /** Load a complete graph without auto-playing it. */
  openSound: (sound: Sound) => Promise<void>;
  /** Put a design kept with the project back on the canvas, with no history. */
  restore: (draft: Draft) => Promise<void>;
  /** Start the graph from a preset, or from a plain tone with an empty id. */
  startFrom: (presetId: string) => Promise<void>;
  /** Turn the variation in front, or the preset as set, into a graph. */
  openInGraph: () => Promise<void>;
  edit: (change: (sound: Sound) => Sound, options?: EditOptions) => void;
  editGraph: (change: (graph: Graph) => Graph, options?: EditOptions) => void;
  undo: (audible?: boolean) => Promise<void>;
  redo: () => void;
  pick: (picked: Picked) => void;
  /** Delete the selected module or wire. */
  removePicked: () => void;
  setAutoPlay: (on: boolean) => void;
};

type EditOptions = {
  /** Joins quick repeats into one step of undo; a tag from `gesture()` always does. */
  tag?: string;
  /** The sound stays the same, such as when a module is moved. */
  silent?: boolean;
};

let gestures = 0;
/** A tag for everything one drag does. */
export const gesture = () => `drag:${++gestures}`;

let lastTag = "";
let lastAt = 0;
let rendering = false;
/** A render asked for while an earlier one was running. */
let wanted: { variations: number; audible: boolean } | null = null;
let hearing: ReturnType<typeof setTimeout> | undefined;
let swapping: ReturnType<typeof setTimeout> | undefined;
let swappedAt = 0;
/** What the quick view last showed, made again when it returns. */
let lastQuick: { request: GenerateRequest; selected: number } | null = null;

export const requestOf = ({ doc: _, ...sound }: Sound, variations: number): GenerateRequest => ({
  ...sound,
  intensity: 0,
  texture: 0,
  layers: null,
  variations,
});

export const useSfx = create<Sfx>((set, get) => {
  const show = (generation: Generation, selected = 0) => set({ generation, selected, pinned: null });

  /** Let the change be heard: swapped into what is playing, or played again. */
  function hear() {
    clearTimeout(hearing);
    const { state, loaded, stop } = useTransport.getState();
    const mine = loaded?.startsWith("variation:") ?? false;
    const playing = mine && state.status === "playing";
    // Resuming would play what it was before the change.
    if (mine && state.status === "paused") void stop();
    if (playing && (state.looping || !get().autoPlay)) return swapSoon();
    if (get().autoPlay) hearing = setTimeout(() => void playSelected(false), HEAR_MS);
  }

  /**
   * Swap the change into what is playing. Each swap fades, so they are spaced
   * out; the last one always happens.
   */
  function swapSoon() {
    if (swapping !== undefined) return;
    swapping = setTimeout(
      () => {
        swapping = undefined;
        swappedAt = Date.now();
        const { state, loaded } = useTransport.getState();
        // Stopped meanwhile: leave it stopped.
        if (state.status === "playing" && loaded?.startsWith("variation:")) void playSelected(true);
      },
      Math.max(0, swappedAt + SWAP_MS - Date.now()),
    );
  }

  async function playSelected(keep: boolean) {
    const { generation, selected } = get();
    if (!generation) return;
    const target = { kind: "variation" as const, generation: generation.id, index: selected };
    await useTransport.getState().play(target, keep ? { keep } : undefined);
  }

  /**
   * Make the sound again. Edits made meanwhile share the next render, and each
   * finished one is shown, so that a long drag is seen and heard as it goes.
   */
  async function render(variations = 1, audible = true) {
    wanted = { variations, audible };
    if (rendering) return;
    rendering = true;
    while (wanted !== null) {
      const next: { variations: number; audible: boolean } = wanted;
      wanted = null;
      const { sound, mode } = get();
      if (!sound || mode !== "graph") break;
      await guard(async () => {
        const generation = await ipc.generate(requestOf(sound, next.variations), true);
        // The other view is on its way.
        if (get().mode !== "graph") return;
        show(generation);
        useStore.setState({ error: null });
        if (next.audible) hear();
      });
    }
    rendering = false;
  }

  function push(sound: Sound, tag = "") {
    const { sound: before, past } = get();
    const now = Date.now();
    const joined =
      tag !== "" && tag === lastTag && (/^(drag:|variation$)/.test(tag) || now - lastAt < MERGE_MS);
    lastTag = tag;
    lastAt = now;
    set({ sound, future: [], past: joined || !before ? past : [...past, before].slice(-HISTORY) });
  }

  /** A graph from elsewhere takes the canvas. */
  function load(sound: Sound, audible: boolean, asset?: string) {
    const doc = ++docs;
    if (asset) set({ links: { ...get().links, [doc]: asset } });
    push({ ...sound, doc });
    if (asset) set({ saved: { ...get().saved, [asset]: keyOf(sound) } });
    // What the quick view made does not belong to this graph.
    const generation = get().mode === "graph" ? get().generation : null;
    set({ designing: false, mode: "graph", generation, picked: null, fit: get().fit + 1 });
    return render(1, audible);
  }

  return {
    designing: false,
    presets: [],
    mode: "graph",
    form: {
      presetId: "",
      durationSecs: 1,
      pitch: 0,
      intensity: 50,
      texture: 50,
      randomness: 25,
      seed: newSeed(),
      seedLocked: false,
      variations: 8,
      layers: null,
      graph: null,
    },
    generation: null,
    selected: 0,
    pinned: null,
    busy: false,
    sound: null,
    past: [],
    future: [],
    picked: null,
    fit: 0,
    autoPlay: true,
    links: {},
    saved: {},
    saving: false,

    openAsset: async (asset) => {
      const { request } = asset;
      if (!request) return;
      set({ designing: false });
      useStore.getState().show("Sounds");
      await guard(async () => {
        const graph = await ipc.soundGraph(request, asset.variation ?? 0);
        const { presetId, durationSecs, randomness, seed } = request;
        // Layers become a graph with the pitch already in it.
        const pitch = request.graph ? request.pitch : 0;
        const { mode, generation, selected } = get();
        if (mode === "quick" && generation) lastQuick = { request: generation.request, selected };
        clearTimeout(hearing);
        set({ generation: null });
        await load({ presetId, durationSecs, pitch, randomness, seed, graph }, false, asset.id);
      });
    },
    save: async (asNew, name) => {
      const { sound, saving } = get();
      if (!sound || saving) return;
      const over = asNew ? null : (linkedAsset(get())?.id ?? null);
      // "Save as new" beside an unchanged name would make two alike.
      const taken = useLibrary.getState().library.assets.some((a) => a.name === name.trim());
      const called = name.trim() && !(asNew && taken) ? name.trim() : suggestedName(get());
      // Clips playing the whole of it, which a longer sound may not fit.
      const before = linkedAsset(get())?.frames;
      const whole = (useMusic.getState().song?.tracks ?? [])
        .flatMap((t) => t.clips)
        .filter((c) => c.source.id === over && c.sourceIn === 0 && c.length === before)
        .map((c) => c.id);
      set({ saving: true });
      const update = await useLibrary
        .getState()
        .replaceSound((session) => ipc.saveSound(requestOf(sound, 1), over, called, session));
      set({ saving: false });
      if (!update) return;
      const { asset, cut, trimCleared } = update;
      const doc = sound.doc ?? 0;
      set({
        links: { ...get().links, [doc]: asset.id },
        saved: { ...get().saved, [asset.id]: keyOf(sound) },
      });
      const { editing } = useEditing.getState();
      if (editing && editing.sourceId === over) {
        const short = (useMusic.getState().song?.tracks ?? [])
          .flatMap((t) => t.clips)
          .filter((c) => whole.includes(c.id) && c.length < asset.frames)
          .map((c) => c.id);
        useEditing.setState({ editing: { ...editing, short } });
      }
      const notes = [
        over ? `Updated “${asset.name}” wherever it is used.` : `Saved “${asset.name}” to the library.`,
        trimCleared && "Its trim no longer fitted and was removed.",
        cut > 0 && `${cut === 1 ? "A clip" : `${cut} clips`} stopped short of the next one.`,
      ];
      useStore.setState({ notice: notes.filter(Boolean).join(" "), error: null });
    },
    restoreVersion: async (id, revision) => {
      const update = await useLibrary
        .getState()
        .replaceSound((session) => ipc.restoreVersion(id, revision, session));
      if (!update) return;
      // The canvas no longer matches what the library has.
      const { [id]: _, ...saved } = get().saved;
      set({ saved });
      useStore.setState({ notice: `Brought back an earlier “${update.asset.name}”.` });
    },

    connect: async () => {
      await guard(async () => {
        const presets = await ipc.listPresets();
        set({ presets });
        const first = presets[0];
        if (first && !get().form.presetId) get().choosePreset(first.id);
      });
    },
    opened: async () => {
      const { mode, sound, presets, form } = get();
      const preset = presets.find((p) => p.id === form.presetId);
      if (mode !== "graph" || sound || !preset) return;
      await guard(async () => {
        const request = { ...form, ...presetDefaults(preset), randomness: 0 };
        const graph = await ipc.soundGraph(request, 0);
        if (get().sound) return;
        const { id: presetId, durationSecs, randomness } = preset;
        load({ presetId, durationSecs, pitch: 0, randomness, seed: form.seed, graph }, false);
      });
    },
    setMode: async (mode) => {
      set({ designing: false });
      if (mode === get().mode) return;
      if (mode === "graph") {
        const { generation, selected } = get();
        if (generation) lastQuick = { request: generation.request, selected };
        set({ mode, generation: null });
        if (get().sound) await render(1, false);
        else await get().opened();
        return;
      }
      clearTimeout(hearing);
      set({ mode, generation: null });
      const last = lastQuick;
      if (!last) return;
      await guard(async () => {
        const generation = await ipc.generate(last.request, true);
        if (get().mode === "quick" && !get().generation) show(generation, last.selected);
      });
    },
    change: (changes) => set({ form: { ...get().form, ...changes } }),
    choosePreset: (id) => {
      const preset = get().presets.find((p) => p.id === id);
      if (preset) get().change(presetDefaults(preset));
    },
    generate: async () => {
      const { form, busy, mode, generation, sound } = get();
      if (mode === "graph") {
        if (!sound) return;
        // Asked again: another set.
        if (generation && generation.variations.length > 1) push({ ...sound, seed: newSeed() }, "seed");
        await render(form.variations);
        return;
      }
      if (busy || !form.presetId) return;
      const { seedLocked, ...values } = form;
      const request = { ...values, seed: seedLocked ? form.seed : newSeed() };
      set({ busy: true });
      await guard(async () => {
        const made = await ipc.generate(request);
        get().change({ seed: request.seed });
        show(made);
        useStore.setState({ error: null });
        await get().play();
      });
      set({ busy: false });
    },
    select: async (index) => {
      const { generation, sound, mode } = get();
      const variation = generation?.variations[index];
      if (!variation) return;
      set({ selected: index });
      if (mode === "graph" && sound && variation.graph) {
        // The canvas shows the variation being heard, ready to be changed.
        push({ ...sound, graph: variation.graph, seed: variation.seed }, "variation");
      }
      clearTimeout(hearing);
      await get().play();
    },
    play: () => playSelected(false),
    pin: () => set({ pinned: get().pinned === get().selected ? null : get().selected }),
    swap: async () => {
      const { pinned, selected } = get();
      if (pinned === null || pinned === selected) return;
      set({ pinned: selected });
      await get().select(pinned);
    },
    varyAgain: async (asset) => {
      const { request } = asset;
      if (!request || request.graph || request.layers) return;
      set({ designing: false });
      useStore.getState().show("Sounds");
      await get().setMode("quick");
      set({ form: { ...request, seedLocked: true } });
    },

    restore: async ({ asset, saved, ...sound }) => {
      // Checked by the engine before anything is shown.
      const graph = await ipc.soundGraph(requestOf(sound, 1), 0);
      clearTimeout(hearing);
      lastTag = "";
      const { fit } = get();
      const doc = ++docs;
      const restored = { ...sound, graph, doc };
      set({
        sound: restored,
        links: asset ? { ...get().links, [doc]: asset } : get().links,
        saved:
          asset && saved
            ? { ...get().saved, [asset]: saved === keyOf(sound) ? keyOf(restored) : saved }
            : get().saved,
        past: [],
        future: [],
        picked: null,
        generation: null,
        fit: fit + 1,
      });
      await render(1, false);
    },
    openSound: (sound) => {
      const { mode, generation, selected } = get();
      if (mode === "quick" && generation) lastQuick = { request: generation.request, selected };
      clearTimeout(hearing);
      set({ generation: null });
      const ready = load(sound, false);
      useStore.getState().show("Sounds");
      return ready;
    },
    startFrom: async (presetId) => {
      const preset = get().presets.find((p) => p.id === presetId);
      await guard(async () => {
        const settings = preset ? presetDefaults(preset) : { presetId: "", durationSecs: 1, randomness: 25 };
        const graph = await ipc.soundGraph({ ...get().form, ...settings, graph: null, randomness: 0 }, 0);
        const { durationSecs, randomness } = settings;
        load({ presetId, durationSecs, pitch: 0, randomness, seed: newSeed(), graph }, true);
      });
    },
    openInGraph: async () => {
      const { generation, selected, form } = get();
      const made = generation && !generation.request.graph ? generation : null;
      const { seedLocked: _, ...values } = form;
      const request = made?.request ?? { ...values, randomness: 0 };
      await guard(async () => {
        const graph = await ipc.soundGraph(request, made ? selected : 0);
        if (made) lastQuick = { request, selected };
        const { presetId, durationSecs, seed } = request;
        load({ presetId, durationSecs, pitch: 0, randomness: form.randomness, seed, graph }, true);
      });
    },
    edit: (change, { tag, silent } = {}) => {
      const { sound } = get();
      if (!sound) return;
      const next = change(sound);
      if (next === sound) return;
      push(next, tag);
      if (!silent) void render();
    },
    editGraph: (change, options) =>
      get().edit((sound) => {
        const graph = change(sound.graph);
        return graph === sound.graph ? sound : { ...sound, graph };
      }, options),
    undo: async (audible = true) => {
      const { sound, past, future } = get();
      const previous = past.at(-1);
      if (!sound || !previous) return;
      lastTag = "";
      set({ sound: previous, past: past.slice(0, -1), future: [sound, ...future] });
      clearTimeout(hearing);
      await render(1, audible);
    },
    redo: () => {
      const { sound, past, future } = get();
      const [next, ...rest] = future;
      if (!sound || !next) return;
      lastTag = "";
      set({ sound: next, past: [...past, sound], future: rest });
      void render();
    },
    pick: (picked) => set({ picked }),
    removePicked: () => {
      const { picked, editGraph } = get();
      if (!picked) return;
      editGraph((graph) => ("node" in picked ? removeNode(graph, picked.node) : unjoin(graph, picked.wire)));
      set({ picked: null });
    },
    setAutoPlay: (autoPlay) => {
      if (!autoPlay) clearTimeout(hearing);
      set({ autoPlay });
    },
  };
});

/** The library sound Save would save over. */
export function linkedAsset({ sound, links }: Pick<Sfx, "sound" | "links">) {
  const id = sound?.doc === undefined ? undefined : links[sound.doc];
  return useLibrary.getState().library.assets.find((a) => a.id === id);
}

export function soundState(state: Pick<Sfx, "sound" | "links" | "saved">) {
  const asset = linkedAsset(state);
  if (!asset || !state.sound) return "new";
  return state.saved[asset.id] === keyOf(state.sound) ? "saved" : "changed";
}

/** A name for a sound not yet in the library. */
export function suggestedName({ sound, presets }: Pick<Sfx, "sound" | "presets">) {
  const base = presets.find((p) => p.id === sound?.presetId)?.name ?? "Sound";
  const taken = new Set(useLibrary.getState().library.assets.map((a) => a.name));
  let n = 1;
  while (taken.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

/** Undo and redo act on the graph while it is in front. */
export const editingGraph = () =>
  useStore.getState().workspace === "Sounds" &&
  !useSfx.getState().designing &&
  useSfx.getState().mode === "graph";

export const isGenerating = () => rendering || useSfx.getState().busy;

useSfx.subscribe(({ generation, presets }, previous) => {
  if (generation === previous.generation) return;
  const base = presets.find((p) => p.id === generation?.request.presetId)?.name ?? "Sound";
  useSoundSelection.getState().begin(
    generation?.variations.map((_, index) => ({
      base,
      save: (name, session) => ipc.saveVariation(generation.id, index, name, undefined, session),
    })) ?? [],
  );
});

useStore.subscribe((state, before) => {
  if (state.app?.projectSession !== before.app?.projectSession)
    useSfx.setState({ links: {}, saved: {}, saving: false });
});
