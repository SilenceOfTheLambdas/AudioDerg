import { create } from "zustand";
import type { AppError } from "../generated/AppError.ts";
import type { AppSettings } from "../generated/AppSettings.ts";
import type { AppState } from "../generated/AppState.ts";
import { ipc, toAppError } from "./ipc.ts";

export const WORKSPACES = [
  "Overview",
  "Sound FX Studio",
  "Synth Studio",
  "Music Studio",
  "Audio Editor",
  "Asset Library",
  "Exports",
  "Settings",
] as const;
export type Workspace = (typeof WORKSPACES)[number];

type Store = {
  app: AppState | null;
  workspace: Workspace;
  dialog: "new" | "open" | null;
  error: AppError | null;
  notice: string | null;
  show: (workspace: Workspace) => void;
  openDialog: (dialog: Store["dialog"]) => void;
  dismiss: () => void;
  /** Run a command that returns new state. Failures show in the error banner. */
  run: (command: () => Promise<AppState>) => Promise<boolean>;
  save: () => Promise<void>;
  changeSettings: (changes: Partial<AppSettings>) => Promise<boolean>;
};

export const useStore = create<Store>((set, get) => ({
  app: null,
  workspace: "Overview",
  dialog: null,
  error: null,
  notice: null,
  show: (workspace) => set({ workspace }),
  openDialog: (dialog) => set({ dialog, error: null }),
  dismiss: () => set({ error: null, notice: null }),
  run: async (command) => {
    try {
      set({ app: await command(), error: null, notice: null });
      return true;
    } catch (error) {
      set({ error: toAppError(error) });
      return false;
    }
  },
  save: async () => {
    if (!get().app?.project) return;
    try {
      await ipc.saveProject();
      set({ notice: "Project saved", error: null });
    } catch (error) {
      set({ error: toAppError(error) });
    }
  },
  changeSettings: async (changes) => {
    const settings = get().app?.settings;
    if (!settings) return false;
    return get().run(() => ipc.updateSettings({ ...settings, ...changes }));
  },
}));

/** Run something whose failure should show in the error banner. */
export async function guard(command: () => Promise<unknown>): Promise<boolean> {
  try {
    await command();
    return true;
  } catch (error) {
    useStore.setState({ error: toAppError(error) });
    return false;
  }
}
