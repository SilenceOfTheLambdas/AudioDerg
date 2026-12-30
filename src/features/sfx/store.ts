import { create } from "zustand";
import type { Generation } from "../../generated/Generation.ts";
import type { PresetInfo } from "../../generated/PresetInfo.ts";
import type { TransportState } from "../../generated/TransportState.ts";
import { ipc, toAppError } from "../../lib/ipc.ts";
import { useStore } from "../../lib/store.ts";

export const newSeed = () => crypto.getRandomValues(new Uint32Array(1))[0] as number;

export type Form = {
  presetId: string;
  durationSecs: number;
  pitch: number;
  intensity: number;
  texture: number;
  randomness: number;
  seed: number;
  seedLocked: boolean;
  variations: number;
};

/** The controls a preset sets, also the values a double-click restores. */
export function presetDefaults(preset: PresetInfo) {
  const { id, durationSecs, intensity, texture, randomness } = preset;
  return { presetId: id, durationSecs, pitch: 0, intensity, texture, randomness };
}

type Sfx = {
  presets: PresetInfo[];
  form: Form;
  generation: Generation | null;
  selected: number;
  busy: boolean;
  transport: TransportState;
  connect: () => Promise<void>;
  change: (changes: Partial<Form>) => void;
  choosePreset: (id: string) => void;
  generate: () => Promise<void>;
  select: (index: number) => Promise<void>;
  play: () => Promise<void>;
  togglePlay: () => Promise<void>;
  pause: () => Promise<void>;
  stop: () => Promise<void>;
  toggleLoop: () => Promise<void>;
};

/** Failures of any audio command show in the shared error banner. */
async function guard(command: () => Promise<unknown>) {
  try {
    await command();
  } catch (error) {
    useStore.setState({ error: toAppError(error) });
  }
}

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
  },
  generation: null,
  selected: 0,
  busy: false,
  transport: { status: "stopped", positionSecs: 0, durationSecs: 0, looping: false, error: null },
  connect: () =>
    guard(async () => {
      await ipc.watchTransport((transport) => set({ transport }));
      const presets = await ipc.listPresets();
      set({ presets });
      const first = presets[0];
      if (first && !get().form.presetId) get().choosePreset(first.id);
    }),
  change: (changes) => set({ form: { ...get().form, ...changes } }),
  choosePreset: (id) => {
    const preset = get().presets.find((p) => p.id === id);
    if (preset) get().change(presetDefaults(preset));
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
      set({ generation, selected: 0 });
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
  play: () =>
    guard(async () => {
      const { generation, selected } = get();
      if (generation) await ipc.playVariation(generation.id, selected);
    }),
  togglePlay: async () => {
    const { status } = get().transport;
    if (status === "playing") await get().pause();
    else if (status === "paused") await guard(ipc.resume);
    else await get().play();
  },
  pause: () => guard(ipc.pause),
  stop: () => guard(ipc.stop),
  toggleLoop: () => guard(() => ipc.setLoop(!get().transport.looping)),
}));
