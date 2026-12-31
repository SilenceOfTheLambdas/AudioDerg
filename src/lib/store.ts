import { create } from "zustand";
import type { AppError } from "../generated/AppError.ts";
import type { AppSettings } from "../generated/AppSettings.ts";
import type { AppState } from "../generated/AppState.ts";
import { ipc, toAppError } from "./ipc.ts";

export const WORKSPACES = [
  "Home",
  "Sounds",
  "Ambience",
  "Music",
  "Audio",
  "Settings",
  // No tab of their own: the library panel and the Project menu lead to them.
  "Library",
  "Exports",
] as const;
export type Workspace = (typeof WORKSPACES)[number];

type Store = {
  app: AppState | null;
  workspace: Workspace;
  dialog: "new" | "open" | "saveAs" | "about" | null;
  /** Whether everything changed has reached the project folder. */
  saveState: "saved" | "saving" | "failed";
  error: AppError | null;
  notice: string | null;
  show: (workspace: Workspace) => void;
  openDialog: (dialog: Store["dialog"]) => void;
  dismiss: () => void;
  /** Run a command that returns new state. Failures show in the error banner. */
  run: (command: () => Promise<AppState>) => Promise<boolean>;
  switching: boolean;
  switchProject: (command: () => Promise<AppState>) => Promise<boolean>;
  save: () => Promise<void>;
  changeSettings: (changes: Partial<AppSettings>) => Promise<boolean>;
};

export const useStore = create<Store>((set, get) => ({
  app: null,
  workspace: "Home",
  dialog: null,
  saveState: "saved",
  error: null,
  notice: null,
  show: (workspace) => set({ workspace }),
  openDialog: (dialog) => set({ dialog, error: null }),
  dismiss: () => set({ error: null, notice: null }),
  switching: false,
  switchProject: async (command) => {
    if (get().switching) return false;
    set({ switching: true });
    try {
      if (!(await flushWrites())) return false;
      return await get().run(command);
    } finally {
      set({ switching: false });
    }
  },
  run: async (command) => {
    const session = projectSession();
    try {
      const app = await command();
      if (session !== projectSession()) return false;
      set({ app, error: null, notice: null });
      return true;
    } catch (error) {
      set({ error: toAppError(error) });
      return false;
    }
  },
  save: async () => {
    const session = projectSession();
    if (!session || get().switching) return;
    set({ notice: null });
    if (!(await flushWrites(true))) return;
    try {
      await ipc.saveProject(session);
      if (session === projectSession() && !pending.size && !failed.size) {
        set({ notice: "Project saved", error: null });
      }
    } catch (error) {
      if (session === projectSession()) set({ error: toAppError(error) });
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

export const projectSession = () => useStore.getState().app?.projectSession;

type Write = (session: string) => Promise<unknown>;
const pending = new Map<string, Promise<boolean>>();
const inFlight = new Set<Promise<boolean>>();
const failed = new Map<string, { write: Write; error: AppError }>();

useStore.subscribe((state, before) => {
  if (state.app?.projectSession !== before.app?.projectSession) {
    pending.clear();
    inFlight.clear();
    failed.clear();
    useStore.setState({ saveState: "saved" });
  }
});

/**
 * Serialize each document or asset independently. A draft replaces its entire
 * document, so only the latest failed snapshot needs to survive for Ctrl+S.
 * Editor operations instead change the visible state only after success.
 */
export function enqueueWrite(key: string, write: Write, draft = false): Promise<boolean> {
  const session = projectSession();
  if (!session) return Promise.resolve(false);
  failed.delete(key);
  const result = (pending.get(key) ?? Promise.resolve()).then(async () => {
    if (session !== projectSession()) return false;
    try {
      await write(session);
      return session === projectSession();
    } catch (cause) {
      if (session !== projectSession()) return false;
      const error = toAppError(cause);
      if (draft && pending.get(key) === result) failed.set(key, { write, error });
      useStore.setState({ error, notice: null });
      return false;
    } finally {
      inFlight.delete(result);
      if (pending.get(key) === result) pending.delete(key);
      if (!inFlight.size && session === projectSession())
        useStore.setState({ saveState: failed.size ? "failed" : "saved" });
    }
  });
  inFlight.add(result);
  pending.set(key, result);
  useStore.setState({ saveState: "saving" });
  return result;
}

/** Include writes queued while waiting. Only an explicit save retries a failed draft. */
export async function flushWrites(retry = false): Promise<boolean> {
  const session = projectSession();
  if (retry) {
    for (const [key, { write }] of failed) void enqueueWrite(key, write, true);
  }
  let ok = true;
  while (inFlight.size && session === projectSession()) {
    const results = await Promise.all(inFlight);
    if (results.includes(false)) ok = false;
  }
  if (session !== projectSession()) return false;
  for (const { error } of failed.values()) {
    useStore.setState({
      error: { ...error, message: `${error.message} Save project to retry.` },
      notice: null,
    });
    return false;
  }
  return ok;
}

/** A background reload must never replace an unsaved draft. */
export async function waitForWrite(key: string): Promise<boolean> {
  const session = projectSession();
  while (pending.has(key) && session === projectSession()) await pending.get(key);
  return session === projectSession() && !failed.has(key);
}
