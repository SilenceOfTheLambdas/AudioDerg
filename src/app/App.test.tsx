import { mockIPC } from "@tauri-apps/api/mocks";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useEditor } from "../features/editor/store.ts";
import { useExport } from "../features/export/store.ts";
import { useSoundSelection } from "../features/export/variations.ts";
import { useLibrary } from "../features/library/store.ts";
import { useEditing } from "../features/music/editing.ts";
import { useMusic } from "../features/music/store.ts";
import { MODULES } from "../features/sfx/graph.ts";
import { useSfx } from "../features/sfx/store.ts";
import type { AppState } from "../generated/AppState.ts";
import type { Asset } from "../generated/Asset.ts";
import type { GenerateRequest } from "../generated/GenerateRequest.ts";
import type { Graph } from "../generated/Graph.ts";
import type { Song } from "../generated/Song.ts";
import { ipc } from "../lib/ipc.ts";
import { useStore } from "../lib/store.ts";
import { App } from "./App.tsx";
import { playingName } from "./playback.ts";

const initial = useStore.getState();
const initialSfx = useSfx.getState();
const initialLibrary = useLibrary.getState();
const initialEditor = useEditor.getState();
const initialExport = useExport.getState();
let assets: Asset[];
const DOOR: Asset = {
  id: "a1",
  name: "Door slam",
  kind: "sfx",
  category: "",
  favourite: false,
  tags: ["metal"],
  collections: [],
  licence: "",
  attribution: "",
  licenceUrl: "",
  termsNote: "",
  origin: "import",
  format: "wav",
  sampleRate: 48000,
  channels: 1,
  frames: 48000,
  edits: [],
  loopStart: null,
  loopEnd: null,
  originalFilename: "door.wav",
  request: null,
  variation: null,
  revision: 1,
  createdAt: "2026-12-30T00:00:00Z",
  missing: false,
};
const PRESET = { durationSecs: 0.5, intensity: 60, texture: 40, randomness: 25 };
const GRAPH: Graph = {
  nodes: [
    { id: 1, x: 0, y: 0, module: MODULES.oscillator.fresh() },
    { id: 2, x: 208, y: 0, module: MODULES.output.fresh() },
  ],
  wires: [{ from: 1, to: 2, port: "in", amount: 1 }],
};
let generations: number;
/** The stored arrangement, when a test needs one. */
let arrangement: Song | null;
let state: AppState;
let calls: [string, unknown][];

beforeEach(() => {
  useStore.setState(initial, true);
  useSfx.setState(initialSfx, true);
  useLibrary.setState(initialLibrary, true);
  useEditor.setState(initialEditor, true);
  useExport.setState(initialExport, true);
  assets = [DOOR, { ...DOOR, id: "a2", name: "Rain loop", tags: [], origin: "procedural" }];
  calls = [];
  generations = 0;
  arrangement = null;
  state = {
    version: "0.1.0",
    errorLog: "/home/dev/.config/AudioDerg/errors.log",
    project: null,
    projectSession: null,
    recents: [{ name: "Old", path: "/gone/Old.adproj", missing: true }],
    settings: {
      uiScale: 1,
      inspectorCollapsed: false,
      libraryCollapsed: false,
      reopenLastProject: true,
      projectFolder: "/home/dev/AudioDerg",
      audioDevice: "",
      bufferSize: 512,
      volume: 0.8,
      mcpOnOpen: "off",
    },
  };
  mockIPC((command, args) => {
    calls.push([command, args]);
    if (command === "create_project") {
      const { name } = args as { name: string };
      if (name === "Taken") {
        throw { code: "project.exists", message: "Taken already exists.", detail: null, retryable: false };
      }
      state = {
        ...state,
        projectSession: "new",
        project: {
          id: "1",
          name,
          path: `/home/dev/AudioDerg/${name}.adproj`,
          description: "",
          createdAt: "2026-12-30T00:00:00Z",
        },
      };
    }
    if (command === "save_project") return null;
    if (command === "draft" || command === "save_draft" || command === "log_error") return null;
    if (command === "list_presets") {
      return [
        { id: "scifi.laser", name: "Laser", category: "scifi", ...PRESET },
        { id: "impacts.thud", name: "Thud", category: "impacts", ...PRESET, durationSecs: 0.3 },
      ];
    }
    if (command === "sound_graph") return GRAPH;
    if (command === "generate") {
      const { request } = args as { request: GenerateRequest };
      const variation = { durationSecs: request.durationSecs, peakDb: -6, limitedDb: 0, scopes: [] };
      const own = (i: number) => ({ ...variation, graph: request.graph, seed: request.seed + i });
      const variations = Array.from({ length: request.variations }, (_, i) => own(i));
      generations += 1;
      return { id: generations, request, variations };
    }
    if (command === "library") return { assets, collections: [], orphans: 0, trash: [] };
    if (command === "waveform") return { frames: 48000, channels: [[-0.5, 0.5]] };
    if (command === "set_edits") {
      const { id, edits, loopPoints } = args as {
        id: string;
        edits: Asset["edits"];
        loopPoints: [number, number] | null;
      };
      assets = assets.map((a) =>
        a.id === id
          ? { ...a, edits, loopStart: loopPoints?.[0] ?? null, loopEnd: loopPoints?.[1] ?? null }
          : a,
      );
      return assets.find((a) => a.id === id);
    }
    if (command === "save_variation" || command === "save_design") {
      const { name, index } = args as { name: string; index?: number };
      const asset = { ...DOOR, name, id: `saved-${assets.length}`, variation: index ?? 0 };
      assets = [asset, ...assets];
      return asset;
    }
    if (command === "save_sound") {
      const { id, name, request } = args as { id: string | null; name: string; request: GenerateRequest };
      const before = assets.find((a) => a.id === id);
      const asset = before
        ? { ...before, request, revision: before.revision + 1, frames: before.frames * 2 }
        : { ...DOOR, name, id: `saved-${assets.length}`, origin: "procedural" as const, request };
      assets = before ? assets.map((a) => (a.id === id ? asset : a)) : [asset, ...assets];
      return { asset, cut: 0, trimCleared: false };
    }
    if (command === "add_builtin") {
      const asset = { ...DOOR, id: "built", name: "Laser" };
      assets = [asset, ...assets];
      return asset;
    }
    if (command === "update_settings") {
      state = { ...state, settings: (args as { settings: AppState["settings"] }).settings };
    }
    if (command === "asset_versions") return [{ revision: 1, replacedAt: "2026-12-31T10:00:00Z" }];
    if (command === "song" && arrangement) return arrangement;
    if (command === "song") {
      return {
        tempo: 120,
        beatsPerBar: 4,
        masterDb: 0,
        loopRegion: null,
        tracks: [],
        patterns: [],
      };
    }
    if (command === "instruments") return [];
    if (command === "save_song") return (args as { song: unknown }).song;
    if (command === "song_info") return { frames: 0, peakDb: -120, levels: [] };
    if (command === "preview_exports") {
      const { ids } = args as { ids: string[] };
      return ids.map((id) => [`${id}.wav`, false]);
    }
    if (command === "export_assets") {
      const { ids, settings } = args as { ids: string[]; settings: unknown };
      return ids.map((id) => {
        const name = assets.find((a) => a.id === id)?.name;
        return {
          id: `e-${id}`,
          assetId: id,
          assetName: name,
          settings,
          path: `/tmp/x/${name}.wav`,
          error: null,
          createdAt: "",
        };
      });
    }
    if (/^(watch_|play$|set_loop)|playback/.test(command)) return null;
    return state;
  });
});

async function start() {
  const user = userEvent.setup();
  render(<App />);
  await screen.findByRole("navigation", { name: "Workspaces" });
  return user;
}

describe("shell", () => {
  it("creates a project and shows it", async () => {
    const user = await start();
    await user.click(screen.getAllByRole("button", { name: "New project" })[0] as HTMLElement);
    const dialog = screen.getByRole("dialog", { name: "New project" });
    await user.type(within(dialog).getByLabelText("Name"), "My Game");
    await user.click(within(dialog).getByRole("button", { name: "Create project" }));
    expect(calls).toContainEqual(["create_project", { parent: "/home/dev/AudioDerg", name: "My Game" }]);
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Project menu" }));
    expect(screen.getByRole("menuitem", { name: "Save project" })).toHaveProperty("disabled", false);
    expect(screen.getByRole("complementary", { name: "Inspector" }).textContent).toContain("My Game.adproj");
  });

  it("commits a focused project description before Ctrl+S checkpoints", async () => {
    state = {
      ...state,
      projectSession: "editing",
      project: { id: "1", name: "Game", path: "/p/Game.adproj", description: "", createdAt: "" },
    };
    const user = await start();
    await user.type(screen.getByLabelText("Description"), "New description");
    await user.keyboard("{Control>}s{/Control}");
    await screen.findByText("Project saved");
    expect(calls.filter(([name]) => name === "set_description" || name === "save_project")).toEqual([
      ["set_description", { description: "New description", expectedSession: "editing" }],
      ["save_project", { expectedSession: "editing" }],
    ]);
  });

  it("keeps the dialog open and explains a failure", async () => {
    const user = await start();
    await user.keyboard("{Control>}n{/Control}");
    const dialog = screen.getByRole("dialog", { name: "New project" });
    await user.type(within(dialog).getByLabelText("Name"), "Taken");
    await user.click(within(dialog).getByRole("button", { name: "Create project" }));
    expect(screen.getByRole("alert").textContent).toBe("Taken already exists.");
    expect(dialog.contains(screen.getByRole("alert"))).toBe(true);
  });

  it("flags a missing recent project instead of offering to open it", async () => {
    await start();
    expect(screen.getByRole("button", { name: /Old.*gone/ })).toHaveProperty("disabled", true);
    expect(screen.getByText("Not found")).toBeDefined();
  });

  it("saves a copy under a new name from the project menu", async () => {
    state = {
      ...state,
      projectSession: "editing",
      project: { id: "1", name: "Game", path: "/p/Game.adproj", description: "", createdAt: "" },
    };
    const user = await start();
    await user.click(screen.getByRole("button", { name: "Project menu" }));
    // Arrow keys move through the menu and Escape gives the focus back.
    expect(document.activeElement?.getAttribute("aria-label")).toBe("New project");
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Open project");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Project menu");

    await user.keyboard("{Control>}{Shift>}s{/Shift}{/Control}");
    const dialog = screen.getByRole("dialog", { name: "Save project as" });
    expect(within(dialog).getByLabelText("Name")).toHaveProperty("value", "Game copy");
    await user.click(within(dialog).getByRole("button", { name: "Save as" }));
    expect(calls).toContainEqual([
      "save_project_as",
      { parent: "/p", name: "Game copy", expectedSession: "editing" },
    ]);
  });

  it("marks built-in sounds in the library panel and copies one in when used", async () => {
    const sent = (command: string) => calls.filter(([c]) => c === command).map(([, args]) => args);
    state = {
      ...state,
      projectSession: "A",
      project: { id: "1", name: "Game", path: "/p/Game.adproj", description: "", createdAt: "" },
      settings: { ...state.settings, inspectorCollapsed: true },
    };
    const user = await start();
    await user.keyboard("{Control>}2{/Control}");
    const panel = within(await screen.findByRole("complementary", { name: "Library panel" }));
    expect(panel.getByText("Built-in (2)")).toBeDefined();
    const mine = within(panel.getByRole("list", { name: "My sounds" }));
    expect(mine.getByRole("button", { name: /^Door slam/ })).toBeDefined();
    await user.click(panel.getByRole("button", { name: "Play Laser" }));
    expect(sent("play").at(-1)).toMatchObject({ target: { kind: "preset", id: "scifi.laser" } });
    expect(sent("add_builtin")).toHaveLength(0);
    // The status bar has a name for it.
    expect(playingName("preset:scifi.laser")).toBe("Laser");

    await user.keyboard("{Control>}4{/Control}");
    panel.getByRole("button", { name: "Laser" }).focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(sent("add_builtin")).toMatchObject([{ id: "scifi.laser" }]));

    await user.keyboard("{Control>}b{/Control}");
    await waitFor(() => expect(screen.queryByRole("complementary", { name: "Library panel" })).toBeNull());
  });

  it("switches workspace by keyboard and only saves when a project is open", async () => {
    const user = await start();
    await user.keyboard("{Control>}4{/Control}");
    expect(screen.getByRole("main", { name: "Music" })).toBeDefined();
    await user.keyboard("{Control>}s{/Control}");
    expect(calls.map(([c]) => c)).not.toContain("save_project");
  });

  it("disables what is not built or has nothing to act on", async () => {
    await start();
    for (const name of ["Play", "Stop", "Undo", "Redo", /Export$/]) {
      expect(screen.getByRole("button", { name })).toHaveProperty("disabled", true);
    }
  });
});

describe("Sounds", () => {
  const sent = (command: string) => calls.filter(([c]) => c === command).map(([, args]) => args);

  async function studio() {
    const user = await start();
    await user.keyboard("{Control>}2{/Control}");
    await screen.findByRole("button", { name: "Oscillator", pressed: false });
    return user;
  }
  async function quick() {
    const user = await studio();
    await user.click(screen.getByRole("button", { name: "Quick" }));
    await screen.findByLabelText("Preset");
    calls = [];
    generations = 0;
    return user;
  }
  const graphs = () => sent("generate").map((a) => (a as { request: GenerateRequest }).request.graph);
  const node = (name: string) =>
    within(screen.getByTestId("canvas")).getByRole("button", { name }) as HTMLElement;

  it("shows the first preset as a graph without playing it", async () => {
    await studio();
    expect(node("Output")).toBeDefined();
    await waitFor(() => expect(graphs()).toEqual([GRAPH]));
    expect(sent("generate")).toMatchObject([{ live: true, request: { variations: 1 } }]);
    expect(sent("play")).toHaveLength(0);
  });

  it("adds, plays, undoes and removes modules", async () => {
    const user = await studio();
    await user.click(
      within(screen.getByRole("toolbar", { name: "Add a module" })).getByRole("button", { name: "Filter" }),
    );
    expect(node("Filter").getAttribute("aria-pressed")).toBe("true");
    await waitFor(() => expect(graphs().at(-1)?.nodes).toHaveLength(3));
    await waitFor(() => expect(sent("play")).toHaveLength(1));
    const inspector = within(screen.getByRole("complementary", { name: "Inspector" }));
    expect(inspector.getByLabelText("Cutoff")).toHaveProperty("value", "1200");
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(graphs().at(-1)).toEqual(GRAPH));
    await user.click(screen.getByRole("button", { name: "Redo" }));
    node("Filter").focus();
    await user.keyboard("{Enter}{Delete}");
    expect(screen.queryByRole("button", { name: "Remove module" })).toBeNull();
    await waitFor(() => expect(graphs().at(-1)?.wires).toEqual(GRAPH.wires));
  });

  it("says whether the sound on the canvas is in the library, and saves over it", async () => {
    state = {
      ...state,
      projectSession: "A",
      project: { id: "1", name: "Game", path: "/p/Game.adproj", description: "", createdAt: "" },
    };
    const user = await studio();
    const status = () => screen.getByRole("status", { name: "Sound state" }).textContent;
    const save = () => screen.getByRole("button", { name: "Save" });
    expect(status()).toBe("New, not in library");

    await user.click(save());
    await waitFor(() => expect(status()).toBe("Saved"));
    expect(save()).toHaveProperty("disabled", true);
    expect(sent("save_sound")).toMatchObject([{ id: null, name: "Laser 1" }]);

    // A change is offered back to the same sound, and undo takes it away again.
    const add = within(screen.getByRole("toolbar", { name: "Add a module" }));
    await user.click(add.getByRole("button", { name: "Filter" }));
    expect(status()).toBe("Changed");
    await user.keyboard("{Control>}z{/Control}");
    expect(status()).toBe("Saved");
    await user.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
    await user.click(save());
    await waitFor(() => expect(status()).toBe("Saved"));
    expect(sent("save_sound")[1]).toMatchObject({ id: "saved-2" });

    // Another copy leaves that one alone, under a name of its own.
    await user.click(screen.getByRole("button", { name: "Save as new" }));
    await waitFor(() => expect(sent("save_sound")).toHaveLength(3));
    expect(sent("save_sound")[2]).toMatchObject({ id: null, name: "Laser 2" });

    // A new sound starts unsaved, and an old one opens as saved.
    await user.selectOptions(screen.getByLabelText("New sound"), "blank");
    await waitFor(() => expect(status()).toBe("New, not in library"));
    await user.selectOptions(screen.getByLabelText("Open sound"), "saved-2");
    await waitFor(() => expect(status()).toBe("Saved"));
    expect(screen.getByLabelText("Sound name")).toHaveProperty("value", "Laser 1");
  });

  it("offers to move what follows when a clip's saved sound grows into it", async () => {
    state = {
      ...state,
      projectSession: "A",
      project: { id: "1", name: "Game", path: "/p/Game.adproj", description: "", createdAt: "" },
    };
    const user = await studio();
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent("save_sound")).toHaveLength(1));
    const clip = (id: string, start: number, length: number) => ({
      id,
      source: { kind: "asset" as const, id: "saved-2" },
      start,
      sourceIn: 0,
      length,
      gainDb: 0,
      fadeIn: 0,
      fadeOut: 0,
    });
    const track = { id: "t", name: "Shot", color: "#ffffff", gainDb: 0, pan: 0, mute: false, solo: false };
    arrangement = {
      tempo: 120,
      beatsPerBar: 4,
      masterDb: 0,
      loopRegion: null,
      patterns: [],
      // The second clip is trimmed short, so only the first is asked to grow.
      tracks: [{ ...track, clips: [clip("a", 0, 48000), clip("b", 48000, 100)] }],
    } as unknown as Song;
    act(() => {
      useMusic.setState({ song: arrangement });
      useEditing.setState({
        editing: { clipId: "a", trackId: "t", kind: "sound", sourceId: "saved-2", short: [] },
      });
    });
    const bar = within(screen.getByRole("region", { name: "Editing a clip" }));
    const add = within(screen.getByRole("toolbar", { name: "Add a module" }));
    await user.click(add.getByRole("button", { name: "Filter" }));
    expect(bar.getByText("Save to update the clip.")).toBeDefined();
    await user.click(screen.getByRole("button", { name: "Save" }));

    await user.click(await bar.findByRole("button", { name: "Move what follows" }));
    await waitFor(() => expect(sent("save_song")).toHaveLength(1));
    const { song } = sent("save_song")[0] as { song: Song };
    expect(song.tracks[0]?.clips.map((c) => [c.start, c.length])).toEqual([
      [0, 96000],
      [96000, 100],
    ]);
  });

  it("connects from the inspector alone", async () => {
    const user = await studio();
    await user.click(
      within(screen.getByRole("toolbar", { name: "Add a module" })).getByRole("button", { name: "LFO" }),
    );
    await user.selectOptions(screen.getByLabelText("Connect to"), "Oscillator pitch");
    await waitFor(() =>
      expect(graphs().at(-1)?.wires.at(-1)).toEqual({ from: 3, to: 1, port: "pitch", amount: 12 }),
    );
    await user.click(screen.getByRole("button", { name: "Disconnect Oscillator pitch" }));
    await waitFor(() => expect(graphs().at(-1)?.wires).toHaveLength(1));
  });

  it("opens the variation that is chosen", async () => {
    const user = await studio();
    await user.click(screen.getByRole("button", { name: "Variations" }));
    await user.click(await screen.findByRole("button", { name: "Variation 3" }));
    const base = (sent("generate").at(-1) as { request: GenerateRequest }).request.seed;
    expect(useSfx.getState().sound?.seed).toBe(base + 2);
    expect(sent("play").at(-1)).toMatchObject({ target: { kind: "variation", index: 2 } });
  });

  it("generates from the chosen preset and auditions by key", async () => {
    const user = await quick();
    await user.selectOptions(screen.getByLabelText("Category"), "impacts");
    await user.keyboard("{Control>}{Enter}{/Control}");
    await screen.findByRole("button", { name: "Variation 8" });
    expect(sent("generate")).toMatchObject([
      { request: { presetId: "impacts.thud", durationSecs: 0.3, variations: 8 } },
    ]);
    // Digits belong to a focused dropdown, so leave it first.
    (document.activeElement as HTMLElement).blur();
    await user.keyboard("3");
    expect(sent("play")).toMatchObject([
      { target: { kind: "variation", generation: 1, index: 0 } },
      { target: { kind: "variation", generation: 1, index: 2 } },
    ]);
    expect(screen.getByRole("complementary", { name: "Inspector" }).textContent).toContain("3 of 8");
  });

  it("exports only 2, 5 and 8, reusing the saved asset and keeping A/B independent", async () => {
    state = {
      ...state,
      projectSession: "A",
      project: { id: "1", name: "Game", path: "/p/Game.adproj", description: "", createdAt: "" },
    };
    const user = await quick();
    await user.click(screen.getByRole("button", { name: "Generate" }));
    await user.click(screen.getByRole("button", { name: "Variation 5" }));
    await user.click(screen.getByRole("button", { name: "Pin A" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await user.keyboard("k");
    await user.click(screen.getByLabelText("Select variation 8"));
    await user.click(screen.getByLabelText("Select variation 2"));
    expect(sent("play")).toHaveLength(2);
    expect(useSfx.getState().pinned).toBe(4);
    await user.keyboard("{Control>}e{/Control}");
    const dialog = within(await screen.findByRole("dialog", { name: "Export 3 sounds" }));
    expect(sent("save_variation")).toMatchObject([{ index: 4 }, { index: 1 }, { index: 7 }]);
    expect(sent("export_assets")).toHaveLength(0);
    await dialog.findByText("saved-2.wav");
    await user.click(dialog.getByRole("button", { name: "Export" }));
    expect(sent("export_assets")).toMatchObject([
      { ids: ["saved-3", "saved-2", "saved-4"], expectedSession: "A" },
    ]);
    await user.click(dialog.getByRole("button", { name: "Close" }));
    await user.click(screen.getByRole("button", { name: "Export selected" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(sent("save_variation")).toHaveLength(3);
    await user.click(screen.getByRole("button", { name: "Generate" }));
    expect(screen.getByText("0 selected")).toBeDefined();
  });

  it("retries a partially saved graph selection without duplicating successful saves", async () => {
    state = {
      ...state,
      projectSession: "A",
      project: { id: "1", name: "Game", path: "/p/Game.adproj", description: "", createdAt: "" },
    };
    const user = await studio();
    await user.click(screen.getByRole("button", { name: "Variations" }));
    await user.click(await screen.findByLabelText("Select variation 2"));
    await user.click(screen.getByLabelText("Select variation 6"));
    const original = ipc.saveVariation;
    const save = vi
      .spyOn(ipc, "saveVariation")
      .mockImplementationOnce(original)
      .mockRejectedValueOnce({ code: "io.failed", message: "No space left" });
    try {
      await user.click(screen.getByRole("button", { name: "Save & export" }));
      expect((await screen.findByRole("alert")).textContent).toContain("No space left");
      expect(screen.queryByRole("dialog")).toBeNull();
      await user.click(screen.getByRole("button", { name: "Save & export" }));
      expect(await screen.findByRole("dialog", { name: "Export 2 sounds" })).toBeDefined();
      expect(save.mock.calls.map((args) => args[1])).toEqual([1, 5, 5]);
    } finally {
      save.mockRestore();
    }
  });

  it("keeps a typed seed and leaves typing alone", async () => {
    const user = await quick();
    const seed = screen.getByLabelText("Seed");
    await user.clear(seed);
    await user.type(seed, "1234");
    await user.click(screen.getByRole("button", { name: "Generate" }));
    await user.click(screen.getByRole("button", { name: "Generate" }));
    expect(sent("generate")).toMatchObject([{ request: { seed: 1234 } }, { request: { seed: 1234 } }]);
    const before = sent("play").length;
    await user.type(seed, "2l ");
    expect(sent("play")).toHaveLength(before);
    expect(sent("set_loop")).toHaveLength(0);
  });
});

describe("library, editor and export", () => {
  const sent = (command: string) => calls.filter(([c]) => c === command).map(([, args]) => args);
  const rows = () => within(screen.getByRole("list", { name: "Assets" })).getAllByRole("listitem");

  async function library() {
    state = {
      ...state,
      projectSession: "A",
      project: { id: "1", name: "Game", path: "/p/Game.adproj", description: "", createdAt: "" },
    };
    const user = await start();
    await user.keyboard("{Control>}7{/Control}");
    await screen.findByRole("list", { name: "Assets" });
    return user;
  }

  const open = async (user: Awaited<ReturnType<typeof library>>) => {
    await user.dblClick(screen.getByRole("button", { name: /^Door slam/ }));
    return screen.findByRole("toolbar", { name: "Edit" });
  };

  it("searches names and tags and filters by origin", async () => {
    const user = await library();
    expect(rows()).toHaveLength(2);
    await user.type(screen.getByLabelText("Search by name or tag"), "metal door");
    expect(rows()).toHaveLength(1);
    await user.clear(screen.getByLabelText("Search by name or tag"));
    await user.selectOptions(screen.getByLabelText("Origin filter"), "procedural");
    expect(rows()[0]?.textContent).toContain("Rain loop");
  });

  it("edits with undo and redo", async () => {
    const user = await library();
    await open(user);
    await user.click(screen.getByRole("button", { name: "Reverse" }));
    expect(screen.getByRole("region", { name: "Edits" }).textContent).toContain("Reverse");
    (document.activeElement as HTMLElement).blur();
    await user.keyboard("{Control>}z{/Control}");
    await user.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
    expect(sent("set_edits").map((a) => (a as { edits: unknown[] }).edits)).toEqual([
      [{ op: "reverse" }],
      [],
      [{ op: "reverse" }],
    ]);
  });

  it("selects by keyboard and trims to the selection", async () => {
    const user = await library();
    await open(user);
    screen.getByRole("application").focus();
    await user.keyboard("{ArrowRight}{Shift>}{ArrowRight}{ArrowRight}{/Shift}");
    await user.click(screen.getByRole("button", { name: "Trim to selection" }));
    expect(sent("set_edits")).toMatchObject([{ edits: [{ op: "trim", start: 480, end: 1440 }] }]);
  });

  it("exports checked library rows instead of the asset in the inspector", async () => {
    const user = await library();
    await user.click(screen.getByRole("button", { name: /^Door slam/ }));
    await user.click(screen.getByLabelText("Select Rain loop for export"));
    await user.keyboard("{Control>}e{/Control}");
    const dialog = within(await screen.findByRole("dialog", { name: "Export Rain loop" }));
    await user.click(dialog.getByRole("button", { name: "Export" }));
    expect(sent("export_assets")).toMatchObject([{ ids: ["a2"] }]);
  });

  it("retries a failed file without exporting successful siblings again", async () => {
    const user = await library();
    await user.click(screen.getByRole("button", { name: "Select shown" }));
    await user.click(screen.getByRole("button", { name: "Export selected" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Export 2 sounds" }));
    await dialog.findByText("a2.wav");
    const original = ipc.exportAssets;
    const write = vi.spyOn(ipc, "exportAssets").mockImplementationOnce(async (...args) => {
      const records = await original(...args);
      return records.map((r) => (r.assetId === "a2" ? { ...r, error: "Failed to write" } : r));
    });
    try {
      await user.click(dialog.getByRole("button", { name: "Export" }));
      await user.click(await dialog.findByRole("button", { name: "Retry" }));
      expect(write.mock.calls.map(([ids]) => ids)).toEqual([["a1", "a2"], ["a2"]]);
      expect(dialog.getByRole("list", { name: "Results" }).textContent).toContain("Door slam.wav");
      expect(dialog.getByRole("list", { name: "Results" }).textContent).toContain("Rain loop.wav");
    } finally {
      write.mockRestore();
    }
  });

  it("requests fresh overwrite confirmation after a filename change", async () => {
    const user = await library();
    await user.click(screen.getByRole("button", { name: "Select shown" }));
    await user.click(screen.getByRole("button", { name: "Export selected" }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.click(dialog.getByLabelText(/Replace existing files/));
    await dialog.findByText("a1.wav");
    await user.click(dialog.getByRole("button", { name: "Export" }));
    expect(dialog.getByRole("button", { name: "Confirm replace" })).toBeDefined();
    await user.type(dialog.getByLabelText(/^File name/), "_new");
    await dialog.findByText("a1.wav");
    await user.click(dialog.getByRole("button", { name: "Export" }));
    expect(sent("export_assets")).toHaveLength(0);
    await user.click(dialog.getByRole("button", { name: "Confirm replace" }));
    expect(sent("export_assets")).toHaveLength(1);
  });

  it("exports with a preset", async () => {
    const user = await library();
    await user.click(screen.getByRole("button", { name: /^Door slam/ }));
    await user.keyboard("{Control>}e{/Control}");
    const dialog = screen.getByRole("dialog", { name: "Export Door slam" });
    await user.click(within(dialog).getByRole("button", { name: "Godot music loop" }));
    await user.click(within(dialog).getByRole("button", { name: "Export" }));
    expect(sent("export_assets")).toMatchObject([
      { ids: ["a1"], settings: { format: "ogg", channels: 2, replace: false } },
    ]);
    expect(within(dialog).getByRole("list", { name: "Results" }).textContent).toContain("Door slam.wav");
  });
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { resolve, promise };
}

describe("pending project writes", () => {
  const song: Song = {
    tempo: 100,
    beatsPerBar: 4,
    key: 0,
    scale: "major",
    masterDb: 0,
    loopRegion: null,
    tracks: [],
    patterns: [],
  };
  const tempo = (value: number) => useMusic.getState().edit((s) => ({ ...s, tempo: value }));
  const reverse = { op: "reverse" } as const;
  const gain = { op: "gain", db: -3 } as const;

  beforeEach(() => {
    state = {
      ...state,
      projectSession: "A",
      project: { id: "1", name: "Game", path: "/p/Game.adproj", description: "", createdAt: "" },
    };
    useStore.setState({ app: state });
    useMusic.getState().reset();
    useMusic.setState({ song });
    useLibrary.setState({ library: { assets, collections: [], orphans: 0, trash: [] } });
    useEditor.getState().open("a1");
  });

  afterEach(() => {
    useMusic.getState().reset();
    vi.restoreAllMocks();
  });

  it("checkpoints only after both queued tempos reach storage", async () => {
    const gate = deferred<void>();
    const order: number[] = [];
    vi.spyOn(ipc, "saveSong").mockImplementation(async (next) => {
      await gate.promise;
      order.push(next.tempo);
      return next;
    });
    vi.spyOn(ipc, "saveProject").mockImplementation(async () => {
      order.push(0);
      return null;
    });
    const writes = [tempo(110), tempo(120), useStore.getState().save()];
    await Promise.resolve();
    gate.resolve();
    await Promise.all(writes);
    expect(order).toEqual([110, 120, 0]);
    expect(useStore.getState().notice).toBe("Project saved");
  });

  it("waits for queued writes before changing projects", async () => {
    const gate = deferred<void>();
    const stored: [string, number][] = [];
    vi.spyOn(ipc, "saveSong").mockImplementation(async (next, session) => {
      await gate.promise;
      stored.push([session, next.tempo]);
      return next;
    });
    const open = vi.fn(async () => ({ ...state, projectSession: "B" }));
    const writes = [tempo(110), tempo(120)];
    const switching = useStore.getState().switchProject(open);
    await Promise.resolve();
    expect(open).not.toHaveBeenCalled();
    gate.resolve();
    await Promise.all(writes);
    expect(await switching).toBe(true);
    expect(stored).toEqual([
      ["A", 110],
      ["A", 120],
    ]);
    expect(useStore.getState().app?.projectSession).toBe("B");
  });

  it("keeps a failed draft and blocks checkpoint, export and close until retry", async () => {
    const save = vi
      .spyOn(ipc, "saveSong")
      .mockRejectedValueOnce(new Error("disk full"))
      .mockImplementation(async (next) => next);
    const checkpoint = vi.spyOn(ipc, "saveProject");
    const close = vi.spyOn(ipc, "closeProject");
    await Promise.all([tempo(120), useStore.getState().save()]);
    expect(checkpoint).not.toHaveBeenCalled();
    expect(useStore.getState().notice).toBeNull();
    expect(await useMusic.getState().saved()).toBe(false);
    expect(await useStore.getState().switchProject(close)).toBe(false);
    expect(close).not.toHaveBeenCalled();
    await useMusic.getState().load();
    expect(useMusic.getState().song?.tempo).toBe(120);
    await useStore.getState().save();
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith({ ...song, tempo: 120 }, "A");
    expect(checkpoint).toHaveBeenCalledWith("A");
    expect(useStore.getState().error).toBeNull();
  });

  it("does not add a failed waveform edit to undo history or block the next edit", async () => {
    const editor = useEditor.getState();
    vi.spyOn(ipc, "setEdits").mockRejectedValueOnce(new Error("write failed"));
    await Promise.all([editor.apply(reverse), editor.apply(gain)]);
    expect(assets[0]?.edits).toEqual([gain]);
    expect(useEditor.getState().past.a1).toHaveLength(1);
    await editor.undo();
    expect(assets[0]?.edits).toEqual([]);
  });

  it("drops queued saves and late results when the same project is reopened", async () => {
    const gate = deferred<Song>();
    const started = deferred<void>();
    const save = vi.spyOn(ipc, "saveSong").mockImplementation(() => {
      started.resolve();
      return gate.promise;
    });
    const writes = [tempo(110), tempo(120)];
    await started.promise;
    useStore.setState({ app: { ...state, projectSession: "B" } });
    useMusic.getState().reset();
    useMusic.setState({ song });
    gate.resolve({ ...song, tempo: 110 });
    await Promise.all(writes);
    expect(save).toHaveBeenCalledTimes(1);
    expect(useMusic.getState().song).toEqual(song);
  });

  it("ignores a late waveform reply and discards the remaining work from that session", async () => {
    const editor = useEditor.getState();
    const gate = deferred<Asset>();
    const started = deferred<void>();
    const save = vi.spyOn(ipc, "setEdits").mockImplementation(() => {
      started.resolve();
      return gate.promise;
    });
    const edits = [editor.apply(reverse), editor.apply(gain)];
    await started.promise;
    useStore.setState({ app: { ...state, projectSession: "reopened" } });
    editor.reset();
    editor.open("a1");
    gate.resolve({ ...DOOR, edits: [reverse] });
    await Promise.all(edits);
    expect(save).toHaveBeenCalledTimes(1);
    expect(useLibrary.getState().library.assets[0]?.edits).toEqual([]);
    expect(useEditor.getState().past).toEqual({});
  });

  it("moves the most recently queued loop and restores it on undo", async () => {
    const editor = useEditor.getState();
    await Promise.all([editor.setLoop([100, 300]), editor.apply(reverse)]);
    expect(assets[0]).toMatchObject({ loopStart: 47700, loopEnd: 47900, edits: [reverse] });
    await editor.undo();
    expect(assets[0]).toMatchObject({ loopStart: 100, loopEnd: 300, edits: [] });
  });

  it("edits and removes separate list items without replacing concurrent changes", async () => {
    const editor = useEditor.getState();
    await editor.apply(gain);
    await editor.apply(reverse);
    const quieter = { op: "gain", db: -6 } as const;
    await Promise.all([editor.updateEdit(gain, quieter), editor.updateEdit(reverse, null)]);
    expect(assets[0]?.edits).toEqual([quieter]);
    await editor.undo();
    expect(assets[0]?.edits).toEqual([quieter, reverse]);
  });

  it("serializes overlapping edits, undo and redo on the original asset", async () => {
    const editor = useEditor.getState();
    const gate = deferred<void>();
    const started = deferred<void>();
    const store = ipc.setEdits;
    vi.spyOn(ipc, "setEdits").mockImplementationOnce(async (...args) => {
      started.resolve();
      await gate.promise;
      return store(...args);
    });
    const edits = [editor.apply(reverse), editor.apply(gain)];
    await started.promise;
    editor.open("a2");
    editor.select({ start: 10, end: 20 });
    gate.resolve();
    await Promise.all(edits);
    expect(assets[0]?.edits).toEqual([reverse, gain]);
    expect(assets[1]?.edits).toEqual([]);
    expect(useEditor.getState().selection).toEqual({ start: 10, end: 20 });
    editor.open("a1");
    await Promise.all([editor.undo(), editor.undo(), editor.redo(), editor.redo()]);
    expect(calls.filter(([name]) => name === "set_edits").map(([, args]) => (args as Asset).edits)).toEqual([
      [reverse],
      [reverse, gain],
      [reverse],
      [],
      [reverse],
      [reverse, gain],
    ]);
    await useLibrary.getState().reset(true);
    expect(useLibrary.getState().library.assets[0]?.edits).toEqual([reverse, gain]);
  });
});

describe("changing project", () => {
  it("carries no export choices or saved marks into the next one", async () => {
    state = {
      ...state,
      projectSession: "A",
      project: { id: "1", name: "A", path: "/p/A.adproj", description: "", createdAt: "" },
    };
    await start();
    useExport.getState().change({ folder: "/out/a", replace: true });
    useSoundSelection.setState({ items: [], marked: [0], saved: { 0: "a1" } });
    useStore.setState({ app: { ...state, projectSession: "B" } });
    await waitFor(() => expect(useExport.getState().settings).toMatchObject({ folder: "", replace: false }));
    expect(useSoundSelection.getState()).toMatchObject({ marked: [], saved: {} });
  });
});
