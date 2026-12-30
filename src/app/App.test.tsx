import { mockIPC } from "@tauri-apps/api/mocks";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { useEditor } from "../features/editor/store.ts";
import { useExport } from "../features/export/store.ts";
import { useLibrary } from "../features/library/store.ts";
import { MODULES } from "../features/sfx/graph.ts";
import { useSfx } from "../features/sfx/store.ts";
import type { AppState } from "../generated/AppState.ts";
import type { Asset } from "../generated/Asset.ts";
import type { GenerateRequest } from "../generated/GenerateRequest.ts";
import type { Graph } from "../generated/Graph.ts";
import { useStore } from "../lib/store.ts";
import { App } from "./App.tsx";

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
  state = {
    version: "0.1.0",
    project: null,
    recents: [{ name: "Old", path: "/gone/Old.adproj", missing: true }],
    settings: {
      uiScale: 1,
      inspectorCollapsed: false,
      reopenLastProject: true,
      projectFolder: "/home/dev/AudioDerg",
      audioDevice: "",
      bufferSize: 512,
      volume: 0.8,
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
    if (command === "library") return { assets, collections: [], orphans: 0 };
    if (command === "waveform") return { frames: 48000, channels: [[-0.5, 0.5]] };
    if (command === "set_edits") {
      const { id, edits } = args as { id: string; edits: Asset["edits"] };
      assets = assets.map((a) => (a.id === id ? { ...a, edits } : a));
    }
    if (command === "export_assets") {
      const { settings } = args as { settings: unknown };
      const record = { id: "e1", assetId: "a1", assetName: "Door slam", settings };
      return [{ ...record, path: "/tmp/x/Door slam.wav", error: null, createdAt: "" }];
    }
    if (/^(watch_|play$|set_loop)|playback|set_edits|save_variation/.test(command)) {
      return command === "save_variation" ? { ...DOOR, name: "Laser 1" } : null;
    }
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
    expect(screen.getByRole("button", { name: "Save project" })).toHaveProperty("disabled", false);
    expect(screen.getByRole("complementary", { name: "Inspector" }).textContent).toContain("My Game.adproj");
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

  it("switches workspace by keyboard and only saves when a project is open", async () => {
    const user = await start();
    await user.keyboard("{Control>}3{/Control}");
    expect(screen.getByRole("main", { name: "Music Studio" })).toBeDefined();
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

describe("Sound FX Studio", () => {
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
      project: { id: "1", name: "Game", path: "/p/Game.adproj", description: "", createdAt: "" },
    };
    const user = await start();
    await user.keyboard("{Control>}5{/Control}");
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
