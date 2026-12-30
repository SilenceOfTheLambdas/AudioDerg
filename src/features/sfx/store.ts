import { create } from "zustand";
import type { Asset } from "../../generated/Asset.ts";
import type { GenerateRequest } from "../../generated/GenerateRequest.ts";
import type { Generation } from "../../generated/Generation.ts";
import type { PresetInfo } from "../../generated/PresetInfo.ts";
import { ipc } from "../../lib/ipc.ts";
import { guard, useStore } from "../../lib/store.ts";
import { useTransport } from "../../lib/transport.ts";
import { useLibrary } from "../library/store.ts";

export const newSeed = () => crypto.getRandomValues(new Uint32Array(1))[0] as number;

export type Form = GenerateRequest & { seedLocked: boolean };

/** The controls a preset sets, also the values a double-click restores. */
export function presetDefaults(preset: PresetInfo) {
  const { id, durationSecs, intensity, texture, randomness } = preset;
  return { presetId: id, durationSecs, pitch: 0, intensity, texture, randomness, layers: null };
}

type Sfx = {
  presets: PresetInfo[];
  form: Form;
  generation: Generation | null;
  selected: number;
  /** The variation pinned as "A" for comparison. */
  pinned: number | null;
  /** Variations of this generation already in the library. */
  saved: number[];
  busy: boolean;
  connect: () => Promise<void>;
  change: (changes: Partial<Form>) => void;
  choosePreset: (id: string) => void;
  editLayers: (on: boolean) => Promise<void>;
  generate: () => Promise<void>;
  select: (index: number) => Promise<void>;
  play: () => Promise<void>;
  pin: () => void;
  swap: () => Promise<void>;
  save: (index: number) => Promise<void>;
  varyAgain: (asset: Asset) => void;
};

export const useSfx = create<Sfx>((set, get) => ({
  presets: [],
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
  },
  generation: null,
  selected: 0,
  pinned: null,
  saved: [],
  busy: false,
  connect: async () => {
    await guard(async () => {
      const presets = await ipc.listPresets();
      set({ presets });
      const first = presets[0];
      if (first && !get().form.presetId) get().choosePreset(first.id);
    });
  },
  change: (changes) => set({ form: { ...get().form, ...changes } }),
  choosePreset: (id) => {
    const preset = get().presets.find((p) => p.id === id);
    if (preset) get().change(presetDefaults(preset));
  },
  editLayers: async (on) => {
    const { presetId, intensity, texture } = get().form;
    if (!on) return get().change({ layers: null });
    await guard(async () => get().change({ layers: await ipc.presetLayers(presetId, intensity, texture) }));
  },
  generate: async () => {
    const { form, busy } = get();
    if (busy || !form.presetId) return;
    const { seedLocked, ...values } = form;
    const request = { ...values, seed: seedLocked ? form.seed : newSeed() };
    set({ busy: true });
    await guard(async () => {
      const generation = await ipc.generate(request);
      get().change({ seed: request.seed });
      set({ generation, selected: 0, pinned: null, saved: [] });
      useStore.setState({ error: null });
      await get().play();
    });
    set({ busy: false });
  },
  select: async (index) => {
    if (!get().generation?.variations[index]) return;
    set({ selected: index });
    await get().play();
  },
  play: async () => {
    const { generation, selected } = get();
    if (generation) {
      await useTransport.getState().play({ kind: "variation", generation: generation.id, index: selected });
    }
  },
  pin: () => set({ pinned: get().pinned === get().selected ? null : get().selected }),
  swap: async () => {
    const { pinned, selected } = get();
    if (pinned === null || pinned === selected) return;
    set({ selected: pinned, pinned: selected });
    await get().play();
  },
  save: async (index) => {
    const { generation, presets } = get();
    if (!generation || !useStore.getState().app?.project) return;
    const preset = presets.find((p) => p.id === generation.request.presetId);
    const name = `${preset?.name ?? "Sound"} ${index + 1}`;
    const ok = await guard(async () => {
      const asset = await ipc.saveVariation(generation.id, index, name);
      await useLibrary.getState().refresh();
      useStore.setState({ notice: `Saved “${asset.name}” to the library` });
    });
    if (ok && get().generation?.id === generation.id) set({ saved: [...get().saved, index] });
  },
  varyAgain: (asset) => {
    if (!asset.request) return;
    set({ form: { ...asset.request, seedLocked: true } });
    useStore.getState().show("Sound FX Studio");
  },
}));
