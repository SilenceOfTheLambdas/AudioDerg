import { Channel, invoke } from "@tauri-apps/api/core";
import type { AppError } from "../generated/AppError.ts";
import type { AppSettings } from "../generated/AppSettings.ts";
import type { AppState } from "../generated/AppState.ts";
import type { Asset } from "../generated/Asset.ts";
import type { AssetDetails } from "../generated/AssetDetails.ts";
import type { AssetUsage } from "../generated/AssetUsage.ts";
import type { AssetVersion } from "../generated/AssetVersion.ts";
import type { AudioDevice } from "../generated/AudioDevice.ts";
import type { Chord } from "../generated/Chord.ts";
import type { ComposeRequest } from "../generated/ComposeRequest.ts";
import type { EditOp } from "../generated/EditOp.ts";
import type { ExportRecord } from "../generated/ExportRecord.ts";
import type { ExportSettings } from "../generated/ExportSettings.ts";
import type { GenerateRequest } from "../generated/GenerateRequest.ts";
import type { Generation } from "../generated/Generation.ts";
import type { Graph } from "../generated/Graph.ts";
import type { ImportReport } from "../generated/ImportReport.ts";
import type { Library } from "../generated/Library.ts";
import type { McpSetup } from "../generated/McpSetup.ts";
import type { Mood } from "../generated/Mood.ts";
import type { Peaks } from "../generated/Peaks.ts";
import type { PlayTarget } from "../generated/PlayTarget.ts";
import type { PresetInfo } from "../generated/PresetInfo.ts";
import type { Restored } from "../generated/Restored.ts";
import type { Scene } from "../generated/Scene.ts";
import type { SceneRequest } from "../generated/SceneRequest.ts";
import type { Song } from "../generated/Song.ts";
import type { SongInfo } from "../generated/SongInfo.ts";
import type { SoundUpdate } from "../generated/SoundUpdate.ts";
import type { SynthPreset } from "../generated/SynthPreset.ts";
import type { TransportState } from "../generated/TransportState.ts";

/** Frames; anything left out means the whole sound. */
export type PlayRange = {
  from?: number;
  until?: number;
  cycle?: [number, number];
  /** Loop even with the transport's loop off. */
  repeat?: boolean;
  /** Carry the position over from what is playing. */
  keep?: boolean;
};

/** Anything thrown across the bridge, as the shared error shape. */
export function toAppError(error: unknown): AppError {
  if (typeof error === "object" && error !== null && "code" in error && "message" in error) {
    return error as AppError;
  }
  return { code: "io.failed", message: "Something went wrong.", detail: String(error), retryable: true };
}

export type DraftKey = "sound" | "family";

/** Write a line to the local error log. */
export function logError(message: string) {
  // Nowhere to report a failure to report.
  invoke("log_error", { message })?.catch(() => {});
}

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (error) {
    const made = toAppError(error);
    logError(`${command}: ${made.message} ${made.detail ?? ""}`);
    throw made;
  }
}

export const ipc = {
  grantMcp: (projectId: string, edit: boolean, receive: (message: McpCall) => void) =>
    call<null>("grant_mcp", { projectId, edit, channel: new Channel<McpCall>(receive) }),
  mcpSetup: () => call<McpSetup>("mcp_setup"),
  mcpRegister: (id: string) => call<McpSetup>("mcp_register", { id }),
  mcpUnregister: (id: string) => call<McpSetup>("mcp_unregister", { id }),
  revokeMcp: () => call<null>("revoke_mcp"),
  mcpReply: (id: number, result: object) => call<null>("mcp_reply", { id, result }),
  describe: (target: PlayTarget) => call<Report>("describe_sound", { target }),
  appState: () => call<AppState>("app_state"),
  createProject: (parent: string, name: string) => call<AppState>("create_project", { parent, name }),
  openProject: (path: string) => call<AppState>("open_project", { path }),
  closeProject: () => call<AppState>("close_project"),
  saveProject: (expectedSession: string) => call<null>("save_project", { expectedSession }),
  setDescription: (description: string, expectedSession: string) =>
    call<AppState>("set_description", { expectedSession, description }),
  saveProjectAs: (parent: string, name: string, expectedSession: string) =>
    call<AppState>("save_project_as", { parent, name, expectedSession }),
  revealProject: () => call<null>("reveal_project"),
  forgetRecent: (path: string) => call<AppState>("forget_recent", { path }),
  updateSettings: (settings: AppSettings) => call<AppState>("update_settings", { settings }),
  pickFolder: () => call<string | null>("pick_folder"),
  draft: (key: DraftKey) => call<string | null>("draft", { key }),
  saveDraft: (key: DraftKey, json: string, expectedSession: string) =>
    call<null>("save_draft", { expectedSession, key, json }),
  listPresets: () => call<PresetInfo[]>("list_presets"),
  /** `live` leaves what is playing alone. */
  previewSynth: (request: GenerateRequest) =>
    call<Generation>("generate", { request, live: true, synth: true }),
  generate: (request: GenerateRequest, live = false) => call<Generation>("generate", { request, live }),
  /** Render an agent's working copy, apart from everything on screen. */
  agentRender: (request: GenerateRequest) => call<Generation>("generate", { request, agent: true }),
  play: (target: PlayTarget, range: PlayRange = {}) => call<null>("play", { target, ...range }),
  waveform: (target: PlayTarget, start: number, end: number | null, buckets: number) =>
    call<Peaks>("waveform", { target, start, end, buckets }),
  soundGraph: (request: GenerateRequest, variation: number) =>
    call<Graph>("sound_graph", { request, variation }),
  saveVariation: (
    generation: number,
    index: number,
    name: string,
    expectedProject?: string,
    expectedSession?: string,
  ) => call<Asset>("save_variation", { generation, index, name, expectedProject, expectedSession }),
  saveSound: (request: GenerateRequest, id: string | null, name: string, expectedSession: string) =>
    call<SoundUpdate>("save_sound", { request, id, name, expectedSession }),
  addBuiltin: (id: string, expectedSession: string) => call<Asset>("add_builtin", { id, expectedSession }),
  assetVersions: (id: string) => call<AssetVersion[]>("asset_versions", { id }),
  restoreVersion: (id: string, revision: number, expectedSession: string) =>
    call<SoundUpdate>("restore_version", { id, revision, expectedSession }),
  saveDesign: (request: GenerateRequest, name: string, expectedSession: string) =>
    call<Asset>("save_design", { request, name, expectedSession }),
  watchDrops: (expectedSession: string, onReport: (report: ImportReport) => void) =>
    call<null>("watch_drops", { expectedSession, channel: new Channel<ImportReport>(onReport) }),
  pickAudioFiles: () => call<string[]>("pick_audio_files"),
  importFiles: (paths: string[], expectedSession: string) =>
    call<ImportReport>("import_files", { paths, expectedSession }),
  library: () => call<Library>("library"),
  updateAsset: (id: string, details: AssetDetails) => call<Asset>("update_asset", { id, details }),
  setEdits: (id: string, edits: EditOp[], loopPoints: [number, number] | null, expectedSession: string) =>
    call<Asset>("set_edits", { expectedSession, id, edits, loopPoints }),
  splitAsset: (id: string, at: number, expectedSession: string) =>
    call<null>("split_asset", { expectedSession, id, at }),
  deleteAsset: (id: string) => call<null>("delete_asset", { id }),
  assetUsage: (id: string) => call<AssetUsage>("asset_usage", { id }),
  restoreAsset: (id: string, expectedSession: string) =>
    call<Restored>("restore_asset", { expectedSession, id }),
  relinkAsset: (id: string) => call<boolean>("relink_asset", { id }),
  recoverOrphans: () => call<number>("recover_orphans"),
  createCollection: (name: string) => call<null>("create_collection", { name }),
  deleteCollection: (id: string) => call<null>("delete_collection", { id }),
  previewExports: (ids: string[], settings: ExportSettings, expectedSession: string) =>
    call<[string, boolean][]>("preview_exports", { expectedSession, ids, settings }),
  exportAssets: (ids: string[], settings: ExportSettings, expectedSession: string) =>
    call<ExportRecord[]>("export_assets", { expectedSession, ids, settings }),
  exportHistory: () => call<ExportRecord[]>("export_history"),
  revealExport: (id: string) => call<null>("reveal_export", { id }),
  song: () => call<Song>("song"),
  saveSong: (song: Song, expectedSession: string) => call<Song>("save_song", { expectedSession, song }),
  songInfo: (song: Song) => call<SongInfo>("song_info", { song }),
  instruments: () => call<SynthPreset[]>("instruments"),
  composeLoop: (song: Song, request: ComposeRequest) => call<Song>("compose_loop", { song, request }),
  exportSong: (settings: ExportSettings, what: string, wrap: boolean, expectedSession: string) =>
    call<ExportRecord>("export_song", { expectedSession, settings, what, wrap }),
  scene: () => call<Scene | null>("scene"),
  saveScene: (scene: Scene, expectedSession: string) => call<Scene>("save_scene", { expectedSession, scene }),
  newScene: (request: SceneRequest) => call<Scene>("new_scene", { request }),
  newChords: (mood: Mood, seed: number) => call<Chord[]>("new_chords", { mood, seed }),
  sceneInfo: (scene: Scene) => call<SongInfo>("scene_info", { scene }),
  sceneToSong: (song: Song, scene: Scene) => call<Song>("scene_to_song", { song, scene }),
  keepScene: (scene: Scene, name: string) => call<Asset>("keep_scene", { scene, name }),
  pause: () => call<null>("pause_playback"),
  resume: () => call<null>("resume_playback"),
  stop: () => call<null>("stop_playback"),
  setLoop: (looping: boolean) => call<null>("set_loop", { looping }),
  audioDevices: () => call<AudioDevice[]>("audio_devices"),
  testTone: () => call<null>("test_tone"),
  watchTransport: (onState: (state: TransportState) => void) =>
    call<null>("watch_transport", { channel: new Channel<TransportState>(onState) }),
};

// Validated by the native MCP listener before delivery.
export type McpCall = {
  id: number;
  name: string;
  args: {
    revision?: number;
    nodeId?: number;
    key?: string;
    value?: number;
    offset?: number;
    label?: string;
    assetId?: string;
    action?: "add_clip" | "move_clip" | "replace_clip" | "remove_clip" | "add_track" | "set_track";
    trackId?: string;
    clipId?: string;
    patternId?: string;
    startSecs?: number;
    gainDb?: number;
    pan?: number;
    mute?: boolean;
    before?: string;
    after?: string;
    seed?: number;
    design?: string;
    presetId?: string;
    intensity?: number;
    texture?: number;
    durationSecs?: number;
    pitchSemitones?: number;
    lowpassHz?: number;
    highpassHz?: number;
    gain?: number;
    fadeIn?: number;
    fadeOut?: number;
    reverse?: boolean;
    roomMix?: number;
    name?: string;
  };
};
export type Report = {
  summary: string;
  frames: number;
  durationMs: number;
  centroidHz: number | null;
  peakDbFS: number | null;
  flatness: number | null;
  sideEnergyFraction: number | null;
};
