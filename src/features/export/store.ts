import { create } from "zustand";
import type { ExportRecord } from "../../generated/ExportRecord.ts";
import type { ExportSettings } from "../../generated/ExportSettings.ts";
import { ipc } from "../../lib/ipc.ts";
import { guard } from "../../lib/store.ts";

export const EXPORT_PRESETS: Record<string, Partial<ExportSettings>> = {
  "Godot SFX": { format: "wav", sampleRate: 48_000, depth: "pcm16", channels: 1 },
  "Godot music loop": { format: "ogg", sampleRate: 48_000, quality: 6, channels: 2 },
  "Archive (FLAC)": { format: "flac", sampleRate: 48_000, depth: "pcm24", channels: 2 },
};

/** "song", "region" and "pattern:<id>" stand for music rather than a sound. */
export const isMusic = (id: string | undefined): id is string =>
  id === "song" || id === "region" || (id?.startsWith("pattern:") ?? false);

export const DEFAULTS: ExportSettings = {
  format: "wav",
  sampleRate: 48_000,
  depth: "pcm16",
  quality: 6,
  channels: 1,
  normalizeDb: null,
  folder: "",
  nameTemplate: "{project}_{asset}_{variation}",
  replace: false,
};

type Exporting = {
  /** Assets the open dialog will export; null when it is closed. */
  ids: string[] | null;
  settings: ExportSettings;
  history: ExportRecord[];
  open: (ids: string[], settings?: ExportSettings) => void;
  close: () => void;
  change: (changes: Partial<ExportSettings>) => void;
  loadHistory: () => Promise<void>;
};

export const useExport = create<Exporting>((set, get) => ({
  ids: null,
  settings: DEFAULTS,
  history: [],
  open: (ids, settings) =>
    set({ ids: [...new Set(ids)], settings: { ...(settings ?? get().settings), replace: false } }),
  close: () => set({ ids: null }),
  change: (changes) => set({ settings: { ...get().settings, ...changes } }),
  loadHistory: async () => {
    await guard(async () => set({ history: await ipc.exportHistory() }));
  },
}));
