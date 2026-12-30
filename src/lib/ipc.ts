import { Channel, invoke } from "@tauri-apps/api/core";
import type { AppError } from "../generated/AppError.ts";
import type { AppSettings } from "../generated/AppSettings.ts";
import type { AppState } from "../generated/AppState.ts";
import type { AudioDevice } from "../generated/AudioDevice.ts";
import type { GenerateRequest } from "../generated/GenerateRequest.ts";
import type { Generation } from "../generated/Generation.ts";
import type { PresetInfo } from "../generated/PresetInfo.ts";
import type { TransportState } from "../generated/TransportState.ts";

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
  listPresets: () => call<PresetInfo[]>("list_presets"),
  generate: (request: GenerateRequest) => call<Generation>("generate", { request }),
  playVariation: (generation: number, index: number) => call<null>("play_variation", { generation, index }),
  pause: () => call<null>("pause_playback"),
  resume: () => call<null>("resume_playback"),
  stop: () => call<null>("stop_playback"),
  setLoop: (looping: boolean) => call<null>("set_loop", { looping }),
  audioDevices: () => call<AudioDevice[]>("audio_devices"),
  testTone: () => call<null>("test_tone"),
  watchTransport: (onState: (state: TransportState) => void) =>
    call<null>("watch_transport", { channel: new Channel<TransportState>(onState) }),
};
