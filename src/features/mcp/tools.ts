import { RATE } from "../../lib/format.ts";
// Agent edits go through the same graph and history as hand edits.
import { ipc, type McpCall, type Report } from "../../lib/ipc.ts";
import { useStore } from "../../lib/store.ts";
import { useTransport } from "../../lib/transport.ts";
import { useEditor } from "../editor/store.ts";
import { useLibrary } from "../library/store.ts";
import { CONTROLS } from "../sfx/controls.ts";
import { addModule, changeModule, MAX_NODES, outputOf } from "../sfx/graph.ts";
import { isGenerating, presetDefaults, requestOf, type Sound, useSfx } from "../sfx/store.ts";
import { designSound, starters } from "../synth/design.ts";
import { arrangementTools } from "./arrangement.ts";
import { ToolError } from "./error.ts";

type Args = McpCall["args"];
let revision = 0;
useSfx.subscribe((s, p) => {
  if (s.sound !== p.sound || s.mode !== p.mode || s.selected !== p.selected || s.generation !== p.generation)
    revision++;
});

export { ToolError };

function asset(id: string) {
  const found = useLibrary.getState().library.assets.find((a) => a.id === id);
  if (!found || found.missing) throw new ToolError("Choose an available asset from inspect_session.");
  return found;
}

async function createSound(args: Args): Promise<Sound> {
  const { seed, presetId, design, assetId } = args;
  if (seed === undefined || [presetId, design, assetId].filter(Boolean).length !== 1)
    throw new ToolError("Choose exactly one presetId, design or assetId and supply a seed.");
  if (!presetId && (args.texture !== undefined || args.intensity !== undefined))
    throw new ToolError("Only presets accept intensity and texture.");
  if (design) {
    const start = starters.find((d) => d.kind === design);
    if (!start) throw new ToolError("Unknown design.");
    return designSound({ ...start, seed, length: args.durationSecs ?? start.length });
  }
  if (assetId) {
    const source = asset(assetId);
    const durationSecs = args.durationSecs ?? Math.max(0.05, Math.min(30, source.frames / RATE));
    return {
      presetId: "",
      pitch: 0,
      randomness: 25,
      seed,
      durationSecs,
      graph: {
        nodes: [
          { id: 1, x: 0, y: 0, module: { type: "sample", assetId, pitch: 0, start: 0, looped: false } },
          {
            id: 2,
            x: 208,
            y: 0,
            module: {
              type: "output",
              start: 0,
              end: 1,
              fadeIn: 0,
              fadeOut: 0,
              blend: 0,
              drive: 0,
              reverse: false,
              gain: 1,
            },
          },
        ],
        wires: [{ from: 1, to: 2, port: "in", amount: 1 }],
      },
    };
  }
  const preset = useSfx.getState().presets.find((p) => p.id === presetId);
  if (!preset) throw new ToolError("Unknown preset. Use inspect_session to list available IDs.");
  const durationSecs = args.durationSecs ?? preset.durationSecs;
  const request = {
    ...presetDefaults(preset),
    seed,
    durationSecs,
    variations: 1,
    randomness: 0,
    intensity: args.intensity ?? preset.intensity,
    texture: args.texture ?? preset.texture,
  };
  const graph = await ipc.soundGraph(request, 0);
  return { presetId: preset.id, seed, durationSecs, graph, pitch: 0, randomness: preset.randomness };
}

export function edited(sound: Sound, args: Args): Sound {
  if (Object.keys(args).length < 2) throw new ToolError("Supply at least one change.");
  let graph = sound.graph;
  const out = outputOf(graph);
  if (!out) throw new ToolError("No output module.");
  const { gain, fadeIn, fadeOut, reverse, lowpassHz, highpassHz, roomMix } = args;
  const output = out.module;
  graph = changeModule(graph, out.id, {
    type: "output",
    gain: gain ?? output.gain,
    fadeIn: fadeIn ?? output.fadeIn,
    fadeOut: fadeOut ?? output.fadeOut,
    reverse: reverse ?? output.reverse,
  });
  if (lowpassHz !== undefined)
    graph = addModule(graph, { type: "filter", kind: "low", cutoff: lowpassHz, q: Math.SQRT1_2 }, null).graph;
  if (highpassHz !== undefined)
    graph = addModule(
      graph,
      { type: "filter", kind: "high", cutoff: highpassHz, q: Math.SQRT1_2 },
      null,
    ).graph;
  if (roomMix !== undefined)
    graph = addModule(graph, { type: "room", size: 0.6, damp: 0.45, mix: roomMix }, null).graph;
  if (graph.nodes.length > MAX_NODES) throw new ToolError("The graph has no room for more modules.");
  return {
    ...sound,
    graph,
    durationSecs: args.durationSecs ?? sound.durationSecs,
    pitch: args.pitchSemitones ?? sound.pitch,
  };
}

function setParameter(sound: Sound, { nodeId, key, value }: Args): Sound {
  const node = sound.graph.nodes.find((n) => n.id === nodeId);
  if (!node || !key || value === undefined) throw new ToolError("Select a graph node and numeric parameter.");
  const control = CONTROLS[node.module.type]?.find((c) => c[1] === key);
  if (!control) throw new ToolError("No such numeric control for this node.");
  const [, , min, max, step] = control;
  if (value < min || value > max || Math.abs(value / step - Math.round(value / step)) > 0.000001)
    throw new ToolError(`Choose a value from ${min} to ${max} in steps of ${step}.`);
  return { ...sound, graph: changeModule(sound.graph, node.id, { [key]: value }) };
}

/** A saved sound as the modules it was made from. */
async function openAsset(id: string): Promise<{ sound: Sound; note?: string }> {
  const source = asset(id);
  const { request } = source;
  if (!request)
    throw new ToolError("That sound has no recipe, such as an import. Use create_sound with its assetId.");
  const graph = await ipc.soundGraph(request, source.variation ?? 0);
  const { presetId, durationSecs, randomness, seed } = request;
  // Layers become a graph with the pitch already in it.
  const pitch = request.graph ? request.pitch : 0;
  return {
    sound: { presetId, durationSecs, randomness, seed, pitch, graph },
    ...(source.edits.length && { note: "Its library edits, such as trim, are not part of the modules." }),
  };
}

/** What the Sound view holds, if it is a graph. */
function shown(): Sound | null {
  const { mode, sound } = useSfx.getState();
  return mode === "graph" ? sound : null;
}

/** The Sound view's render. */
function target() {
  const { generation, selected } = useSfx.getState();
  if (!generation || isGenerating())
    throw new ToolError("No finished Sound FX render. Inspect or create a sound first.");
  return { kind: "variation" as const, generation: generation.id, index: selected };
}

export function compare(a: Report, b: Report) {
  const delta = (key: keyof Omit<Report, "summary">) => {
    const x = a[key],
      y = b[key];
    return x === null || y === null ? null : Number((y - x).toFixed(2));
  };
  const centroidHz = delta("centroidHz");
  const brightness =
    centroidHz === null ? "unknown" : centroidHz === 0 ? "unchanged" : centroidHz < 0 ? "darker" : "brighter";
  return {
    brightness,
    sameLength: a.frames === b.frames,
    delta: {
      frames: delta("frames"),
      durationMs: delta("durationMs"),
      centroidHz,
      peakDbFS: delta("peakDbFS"),
      flatness: delta("flatness"),
      sideEnergyFraction: delta("sideEnergyFraction"),
    },
    before: a.summary,
    after: b.summary,
  };
}

/** One line about a finished request, for the person watching. */
export function summary({ name, args }: McpCall, result: object): string {
  if (name === "compare_sounds") {
    const { brightness, sameLength, delta } = result as ReturnType<typeof compare>;
    const signed = (value: number | null, unit: string) =>
      value === null ? null : `${value > 0 ? "+" : ""}${value} ${unit}`;
    return [
      `Compared ${args.before} with ${args.after}: ${brightness}`,
      signed(delta.centroidHz, "Hz centroid"),
      sameLength ? "same length" : signed(delta.durationMs, "ms"),
      signed(delta.peakDbFS, "dB peak"),
    ]
      .filter(Boolean)
      .join(", ");
  }
  if (name === "create_sound") return `Made a new sound from ${args.presetId ?? args.design ?? "an asset"}`;
  if (name === "open_sound")
    return args.assetId ? "Opened a saved sound to work on" : "Copied your sound to work on";
  if (name === "edit_arrangement") return `Arrangement: ${args.action?.replace("_", " ")}`;
  if (name === "set_parameter") return `Set ${args.key} of module ${args.nodeId} to ${args.value}`;
  if (name === "edit_sound") {
    const changed = Object.entries(args).filter(([key]) => key !== "revision");
    return `Changed ${changed.map(([key, value]) => `${key} to ${value}`).join(", ")}`;
  }
  if (name === "save_variation") return `Saved “${args.name}” to the library`;
  const plain: Partial<Record<McpCall["name"], string>> = {
    inspect_session: "Looked at the session",
    describe_sound: args.label ? `Measured the sound as “${args.label}”` : "Measured a sound",
    preview_sound: "Played the sound",
    stop_playback: "Stopped playback",
    inspect_arrangement: "Looked at the arrangement",
    undo_arrangement: "Undid its last arrangement change",
    show_sound: "Put its sound in the Sound view",
    undo_sound: "Undid its last edit",
  };
  return plain[name] ?? name;
}

/** Reports, the working copy and undo permission live only for one user grant. */
export function sessionTools(
  projectId: string,
  edit: boolean,
  active: () => boolean,
  onWork: (sound: Sound) => void = () => {},
) {
  const reports = new Map<string, Report>();
  // The agent's own sound and render: the Sound view is left as the user has it.
  let work: { sound: Sound; generation: number } | null = null;
  const past: Sound[] = [];
  function check(expected?: number) {
    if (!active() || useStore.getState().app?.project?.id !== projectId)
      throw new ToolError("Access revoked.");
    if (expected !== undefined && (expected !== revision || isGenerating()))
      throw new ToolError("Sound changed or still rendering. Call inspect_session again.");
  }
  const arrange = arrangementTools(() => check());
  const playable = () =>
    work ? { kind: "variation" as const, generation: work.generation, index: 0 } : target();

  /** Render a new working copy; the last one stays if it cannot be made. */
  async function become(sound: Sound) {
    const at = revision;
    const generation = await ipc.agentRender(requestOf(sound, 1));
    check(at);
    work = { sound, generation: generation.id };
    revision++;
    onWork(sound);
  }
  const status = () => ({
    revision,
    seed: work?.sound.seed,
    durationSecs: work?.sound.durationSecs,
    canUndo: past.length > 0,
  });

  return async (call: McpCall): Promise<object> => {
    const { name, args } = call;
    check();
    const sfx = useSfx.getState();
    const app = useStore.getState();
    if (name === "inspect_session") {
      const { library, selectedId } = useLibrary.getState();
      const offset = args.offset ?? 0;
      const sound = work?.sound ?? shown();
      return {
        project: app.app?.project?.name,
        workspace: app.workspace,
        access: edit ? "edit" : "inspect",
        revision,
        selectedAssetId: app.workspace === "Audio Editor" ? useEditor.getState().assetId : selectedId,
        mode: sfx.mode,
        rendering: isGenerating(),
        presetId: sound?.presetId ?? sfx.form.presetId,
        sound,
        source: work ? "working copy" : "sound view",
        controls: Object.fromEntries(
          [...new Set(sound?.graph.nodes.map((n) => n.module.type))].map((kind) => [
            kind,
            CONTROLS[kind]?.map(([, key, min, max, step, unit]) => ({ key, min, max, step, unit })) ?? [],
          ]),
        ),
        selectedModule: sfx.picked,
        variation: sfx.selected,
        hasRender: !!(work || sfx.generation),
        canUndo: past.length > 0,
        playback: useTransport.getState().state.status,
        presets: sfx.presets,
        assets: library.assets
          .slice(offset, offset + 100)
          .map(({ id, name, frames, missing, kind }) => ({ id, name, frames, missing, kind })),
        totalAssets: library.assets.length,
        labels: [...reports.keys()],
      };
    }
    if (name === "describe_sound") {
      const { assetId, label } = args;
      const at = revision;
      const report = await ipc.describe(assetId ? { kind: "asset", id: asset(assetId).id } : playable());
      check(assetId ? undefined : at);
      if (label) {
        reports.delete(label);
        reports.set(label, report);
        if (reports.size > 16) reports.delete(reports.keys().next().value ?? "");
      }
      return { ...report, label, assetId, revision: at };
    }
    if (name === "compare_sounds") {
      const a = reports.get(args.before ?? ""),
        b = reports.get(args.after ?? "");
      if (!a || !b)
        throw new ToolError("Describe both renders with labels first. Only the last 16 are kept.");
      return compare(a, b);
    }
    if (name === "inspect_arrangement") return arrange(call);
    if (!edit) throw new ToolError("Inspection only.");
    if (name === "stop_playback") {
      await ipc.stop();
      return { stopped: true };
    }
    if (app.dialog) throw new ToolError("Close the project dialog first.");
    if (args.revision === undefined) throw new ToolError("Supply the current revision.");
    // The arrangement counts its own revisions.
    if (name === "edit_arrangement" || name === "undo_arrangement") return arrange(call);
    check(args.revision);
    if (name === "preview_sound") {
      const source = playable();
      await ipc.play(source, { repeat: false });
      useTransport.setState({
        loaded: work ? "agent" : `variation:${source.generation}:${source.index}`,
      });
      return { playing: true, revision };
    }
    if (name === "save_variation") {
      const source = playable();
      if (!args.name) throw new ToolError("Give the new asset a name.");
      const saved = await ipc.saveVariation(source.generation, source.index, args.name, projectId);
      check();
      await useLibrary.getState().refresh();
      useStore.setState({ notice: `MCP saved “${saved.name}” to the library` });
      return { assetId: saved.id, name: saved.name, frames: saved.frames, revision };
    }
    if (name === "show_sound") {
      if (!work) throw new ToolError("There is no working copy to show.");
      await sfx.openSound(work.sound);
      return status();
    }
    if (name === "undo_sound") {
      const previous = past.at(-1);
      if (!previous) throw new ToolError("No current agent edit to undo.");
      await become(previous);
      past.pop();
      return status();
    }
    const before = work?.sound;
    let desired: Sound;
    let note: string | undefined;
    if (name === "create_sound") desired = await createSound(args);
    else if (name === "open_sound" && args.assetId)
      ({ sound: desired, note } = await openAsset(args.assetId));
    else {
      const base = name === "open_sound" ? shown() : (before ?? shown());
      if (!base) throw new ToolError("Create or open a sound first.");
      if (name === "open_sound") desired = base;
      else if (name === "set_parameter") desired = setParameter(base, args);
      else if (name === "edit_sound") desired = edited(base, args);
      else throw new ToolError("Unknown tool.");
    }
    check(args.revision);
    // The first change to a copy of the user's sound can be undone too.
    const previous = before ?? (name === "set_parameter" || name === "edit_sound" ? shown() : null);
    await become(desired);
    if (previous) past.push(previous);
    if (past.length > 100) past.shift();
    return { ...status(), ...(note && { note }) };
  };
}
