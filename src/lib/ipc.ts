import { invoke } from "@tauri-apps/api/core";
import type { AppError } from "../generated/AppError.ts";
import type { AppSettings } from "../generated/AppSettings.ts";
import type { AppState } from "../generated/AppState.ts";

/** Anything thrown across the bridge, as the shared error shape. */
export function toAppError(error: unknown): AppError {
  if (typeof error === "object" && error !== null && "code" in error && "message" in error) {
    return error as AppError;
  }
  return { code: "io.failed", message: "Something went wrong.", detail: String(error), retryable: true };
}

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (error) {
    throw toAppError(error);
  }
}

export const ipc = {
  appState: () => call<AppState>("app_state"),
  createProject: (parent: string, name: string) => call<AppState>("create_project", { parent, name }),
  openProject: (path: string) => call<AppState>("open_project", { path }),
  closeProject: () => call<AppState>("close_project"),
  saveProject: () => call<null>("save_project"),
  setDescription: (description: string) => call<AppState>("set_description", { description }),
  forgetRecent: (path: string) => call<AppState>("forget_recent", { path }),
  updateSettings: (settings: AppSettings) => call<AppState>("update_settings", { settings }),
  pickFolder: () => call<string | null>("pick_folder"),
};
