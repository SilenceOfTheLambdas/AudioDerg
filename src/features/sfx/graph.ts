import type { Graph } from "../../generated/Graph.ts";
import type { Module } from "../../generated/Module.ts";
import type { Node } from "../../generated/Node.ts";
import type { Port } from "../../generated/Port.ts";
import type { Wave } from "../../generated/Wave.ts";
import type { Wire } from "../../generated/Wire.ts";

export type Kind = Module["type"];
export type Of<K extends Kind> = Extract<Module, { type: K }>;
export type Points = [number, number][];

/** Size of a module on the canvas, and the grid new ones are placed on. */
export const WIDTH = 160;
export const HEIGHT = 100;
const COLUMN = 208;
const ROW = 132;
const DRAWN_POINTS = 64;
export const MAX_NODES = 64;
export const MAX_POINTS = 32;

type Spec = { name: string; color: string; ports: Port[]; fresh: () => Module };

const SOURCE = "var(--color-voice-1)";
const SHAPE = "var(--color-voice-2)";
const MOTION = "var(--color-voice-3)";
const SPACE = "var(--color-voice-4)";
const LEVEL = "var(--color-voice-5)";

/** In the order the toolbar offers them. The ports match what the engine accepts. */
export const MODULES: Record<Kind, Spec> = {
  oscillator: {
    name: "Oscillator",
    color: SOURCE,
    ports: ["pitch", "amount"],
    fresh: () => ({
      type: "oscillator",
      wave: "saw",
      into: "sine",
      morph: 0,
      freq: 220,
      voices: 1,
      detune: 12,
      width: 0.5,
      drift: 0,
      table: [],
    }),
  },
  noise: { name: "Noise", color: SOURCE, ports: [], fresh: () => ({ type: "noise", colour: "pink" }) },
  sample: {
    name: "Sample",
    color: SOURCE,
    ports: ["pitch"],
    fresh: () => ({ type: "sample", assetId: "", pitch: 0, start: 0, looped: false }),
  },
  filter: {
    name: "Filter",
    color: SHAPE,
    ports: ["in", "cutoff"],
    fresh: () => ({ type: "filter", kind: "low", cutoff: 1200, q: 1 }),
  },
  drive: {
    name: "Drive",
    color: SHAPE,
    ports: ["in", "amount"],
    fresh: () => ({ type: "drive", kind: "soft", amount: 3, mix: 1, level: 0.8 }),
  },
  ring: {
    name: "Ring",
    color: SHAPE,
    ports: ["in", "pitch", "amount"],
    fresh: () => ({ type: "ring", freq: 180, mix: 0.6 }),
  },
  comb: {
    name: "Comb",
    color: SHAPE,
    ports: ["in", "pitch", "amount"],
    fresh: () => ({ type: "comb", freq: 220, feedback: 0.8, mix: 0.5 }),
  },
  level: {
    name: "Level",
    color: LEVEL,
    ports: ["in", "level"],
    fresh: () => ({ type: "level", gain: 1, pan: 0 }),
  },
  chorus: {
    name: "Chorus",
    color: SPACE,
    ports: ["in", "amount"],
    fresh: () => ({ type: "chorus", rate: 0.6, depth: 0.6, mix: 0.6 }),
  },
  echo: {
    name: "Echo",
    color: SPACE,
    ports: ["in", "amount"],
    fresh: () => ({ type: "echo", time: 0.18, feedback: 0.45, tone: 4000, mix: 0.4 }),
  },
  room: {
    name: "Room",
    color: SPACE,
    ports: ["in", "amount"],
    fresh: () => ({ type: "room", size: 0.5, damp: 0.5, mix: 0.3 }),
  },
  curve: {
    name: "Curve",
    color: MOTION,
    ports: [],
    fresh: () => ({
      type: "curve",
      points: [
        [0, 1],
        [1, 0],
      ],
    }),
  },
  lfo: { name: "LFO", color: MOTION, ports: [], fresh: () => ({ type: "lfo", shape: "sine", rate: 5 }) },
  output: {
    name: "Output",
    color: "var(--color-text)",
    ports: ["in"],
    fresh: () => ({
      type: "output",
      gain: 1,
      drive: 0,
      start: 0,
      end: 1,
      fadeIn: 0,
      fadeOut: 0,
      blend: 0,
      reverse: false,
    }),
  },
};

export const isMotion = (module: Module) => module.type === "curve" || module.type === "lfo";
/** Ports that are moved rather than fed with sound. */
export const motionPorts = (module: Module) => MODULES[module.type].ports.filter((p) => p !== "in");
export const wireKey = (wire: Wire) => `${wire.from}-${wire.to}-${wire.port}`;
export const findNode = (graph: Graph, id: number) => graph.nodes.find((n) => n.id === id);
export const outputOf = (graph: Graph) =>
  graph.nodes.find((n): n is Node & { module: Of<"output"> } => n.module.type === "output");

/** "Filter", or "Filter 2" when there are several. */
export function nodeName(graph: Graph, id: number) {
  const node = findNode(graph, id);
  if (!node) return "";
  const alike = graph.nodes.filter((n) => n.module.type === node.module.type);
  const { name } = MODULES[node.module.type];
  return alike.length > 1 ? `${name} ${alike.indexOf(node) + 1}` : name;
}

export function portName(module: Module, port: Port) {
  if (port === "in") return "Sound";
  if (port === "pitch") return "Pitch";
  if (port === "cutoff") return "Cutoff";
  if (port === "level") return "Volume";
  return module.type === "oscillator" ? "Morph" : module.type === "drive" ? "Amount" : "Mix";
}

type Depth = { limit: number; step: number; unit: string; usual: number };

/** How far a wire can move a port, and how far it does at first. */
export function depthOf(module: Module, port: Port): Depth {
  if (port === "pitch") return { limit: 48, step: 0.1, unit: "st", usual: 12 };
  if (port === "cutoff") return { limit: 8, step: 0.1, unit: "oct", usual: 3 };
  if (port === "amount" && module.type === "drive") return { limit: 20, step: 0.1, unit: "", usual: 4 };
  return { limit: 1, step: 0.01, unit: "", usual: port === "amount" ? 0.5 : 1 };
}

/** Whether `from` already reaches `to`, following the wires. */
function reaches(graph: Graph, from: number, to: number): boolean {
  const seen = new Set<number>();
  const next = [from];
  for (let id = next.pop(); id !== undefined; id = next.pop()) {
    if (id === to) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const wire of graph.wires) if (wire.from === id) next.push(wire.to);
  }
  return false;
}

/** Why two modules cannot be joined, or null if they can. */
export function refusal(graph: Graph, from: number, to: number, port: Port): string | null {
  const source = findNode(graph, from)?.module;
  const target = findNode(graph, to)?.module;
  if (!source || !target || source.type === "output" || !MODULES[target.type].ports.includes(port)) {
    return "Those two modules cannot be joined that way.";
  }
  if (isMotion(source) && port === "in") {
    return `${MODULES[source.type].name} moves other modules; it makes no sound itself.`;
  }
  if (reaches(graph, to, from)) return "That wire would feed a module into itself.";
  if (graph.wires.some((w) => w.from === from && w.to === to && w.port === port)) {
    return "Those are already joined.";
  }
  return null;
}

export function join(graph: Graph, from: number, to: number, port: Port, amount?: number): Graph {
  const target = findNode(graph, to);
  if (!target || refusal(graph, from, to, port)) return graph;
  const wire = { from, to, port, amount: amount ?? (port === "in" ? 1 : depthOf(target.module, port).usual) };
  return { ...graph, wires: [...graph.wires, wire] };
}

/** Where a wire dropped anywhere on a module goes: the first port that takes it. */
export function likelyPort(graph: Graph, from: number, to: number): Port | null {
  const target = findNode(graph, to);
  if (!target) return null;
  return MODULES[target.module.type].ports.find((p) => refusal(graph, from, to, p) === null) ?? null;
}

export function unjoin(graph: Graph, key: string): Graph {
  return { ...graph, wires: graph.wires.filter((w) => wireKey(w) !== key) };
}

export function setDepth(graph: Graph, key: string, amount: number): Graph {
  return { ...graph, wires: graph.wires.map((w) => (wireKey(w) === key ? { ...w, amount } : w)) };
}

const mapNode = (graph: Graph, id: number, change: (node: Node) => Node): Graph => ({
  ...graph,
  nodes: graph.nodes.map((n) => (n.id === id ? change(n) : n)),
});

export const moveNode = (graph: Graph, id: number, x: number, y: number) =>
  mapNode(graph, id, (n) => ({ ...n, x, y }));

export const changeModule = (graph: Graph, id: number, changes: Partial<Module>) =>
  mapNode(graph, id, (n) => ({ ...n, module: { ...n.module, ...changes } as Module }));

/** The nearest place at or below (x, y) that is not on top of something. */
function clear(graph: Graph, x: number, y: number) {
  const taken = (at: number) =>
    graph.nodes.some((n) => Math.abs(n.x - x) < WIDTH + 8 && Math.abs(n.y - at) < HEIGHT + 8);
  let at = y;
  while (taken(at)) at += ROW / 2;
  return { x, y: at };
}

type Added = { graph: Graph; id: number };

function place(graph: Graph, module: Module, x: number, y: number): Added {
  const id = Math.max(0, ...graph.nodes.map((n) => n.id)) + 1;
  return { graph: { ...graph, nodes: [...graph.nodes, { id, ...clear(graph, x, y), module }] }, id };
}

/**
 * Add a module where it is heard at once: a source plays into the output, an
 * effect goes after the selected module (or before the output), and a curve or
 * LFO moves the selected module.
 */
export function addModule(graph: Graph, module: Module, selected: number | null): Added {
  const chosen = selected === null ? undefined : findNode(graph, selected);
  const output = outputOf(graph);
  if (!output) return { graph, id: 0 };
  if (isMotion(module)) {
    const free = (port: Port) => !graph.wires.some((w) => w.to === chosen?.id && w.port === port);
    const ports = chosen ? motionPorts(chosen.module) : [];
    const port = ports.find(free) ?? ports[0];
    const at = chosen ?? output;
    const added = place(graph, module, at.x, at.y + ROW);
    return chosen && port ? { ...added, graph: join(added.graph, added.id, chosen.id, port) } : added;
  }
  if (!MODULES[module.type].ports.includes("in")) {
    const x = Math.min(...graph.nodes.map((n) => n.x));
    const y = Math.max(...graph.nodes.map((n) => n.y)) + ROW;
    const added = place(graph, module, x, y);
    return { ...added, graph: join(added.graph, added.id, output.id, "in") };
  }
  const after = chosen && chosen !== output && !isMotion(chosen.module) ? chosen : null;
  const cut = graph.wires.filter(
    (w) => w.port === "in" && (after ? w.from === after.id : w.to === output.id),
  );
  const x = after ? after.x + COLUMN : output.x;
  const wide: Graph = {
    nodes: graph.nodes.map((n) => (n.x > x - COLUMN / 2 ? { ...n, x: n.x + COLUMN } : n)),
    wires: graph.wires.filter((w) => !cut.includes(w)),
  };
  const added = place(wide, module, x, after ? after.y : output.y);
  const from = after ? [after.id] : cut.map((w) => w.from);
  const to = after && cut.length > 0 ? cut.map((w) => w.to) : [output.id];
  let next = added.graph;
  for (const id of new Set(from)) next = join(next, id, added.id, "in");
  for (const id of new Set(to)) next = join(next, added.id, id, "in");
  return { graph: next, id: added.id };
}

/** A curve joined to one port, below the module it moves. */
export function addCurve(graph: Graph, to: number, port: Port): Added {
  const target = findNode(graph, to);
  if (!target) return { graph, id: 0 };
  const added = place(graph, MODULES.curve.fresh(), target.x, target.y + ROW);
  return { ...added, graph: join(added.graph, added.id, to, port) };
}

/** Take a module out. What fed it now feeds what it fed. */
export function removeNode(graph: Graph, id: number): Graph {
  const node = findNode(graph, id);
  if (!node || node.module.type === "output") return graph;
  const before = graph.wires.filter((w) => w.to === id && w.port === "in");
  const after = graph.wires.filter((w) => w.from === id && w.port === "in");
  let next: Graph = {
    nodes: graph.nodes.filter((n) => n !== node),
    wires: graph.wires.filter((w) => w.from !== id && w.to !== id),
  };
  for (const a of before) for (const b of after) next = join(next, a.from, b.to, "in");
  return next;
}

/** A copy that is wired like the original. */
export function duplicateNode(graph: Graph, id: number): Added {
  const node = findNode(graph, id);
  if (!node || node.module.type === "output") return { graph, id };
  const added = place(graph, structuredClone(node.module), node.x, node.y + ROW);
  const copies = graph.wires
    .filter((w) => w.from === id || w.to === id)
    .map((w) => (w.from === id ? { ...w, from: added.id } : { ...w, to: added.id }));
  return { ...added, graph: { ...added.graph, wires: [...graph.wires, ...copies] } };
}

/** Height of one cycle of a wave at `phase`, 0 to 1. */
export function waveAt(wave: Wave, table: number[], phase: number) {
  const p = phase - Math.floor(phase);
  if (wave === "sine") return Math.sin(p * Math.PI * 2);
  if (wave === "triangle") return p < 0.25 ? p * 4 : p < 0.75 ? 2 - p * 4 : p * 4 - 4;
  if (wave === "square") return p < 0.5 ? 1 : -1;
  if (wave === "saw") return 2 * p - 1;
  return table[Math.floor(p * table.length)] ?? 0;
}

/** A wave as points to draw over. */
export const drawnFrom = (wave: Wave, table: number[]) =>
  Array.from({ length: DRAWN_POINTS }, (_, i) =>
    Number(waveAt(wave, table, (i + 0.5) / DRAWN_POINTS).toFixed(3)),
  );

export function curveAt(points: Points, t: number) {
  const next = points.findIndex((p) => p[0] >= t);
  const b = points[next];
  if (!b) return points.at(-1)?.[1] ?? 0;
  const a = points[next - 1];
  if (!a) return b[1];
  return b[0] === a[0] ? b[1] : a[1] + ((b[1] - a[1]) * (t - a[0])) / (b[0] - a[0]);
}

const tidy = (v: number) => Number(v.toFixed(4));

/** Move one point, kept between its neighbours. */
export function movePoint(points: Points, index: number, t: number, v: number, floor: number): Points {
  const low = points[index - 1]?.[0] ?? 0;
  const high = points[index + 1]?.[0] ?? 1;
  const at: [number, number] = [
    tidy(Math.min(high, Math.max(low, t))),
    tidy(Math.min(1, Math.max(floor, v))),
  ];
  return points.map((p, i) => (i === index ? at : p));
}

/** Add a point in time order. */
export function insertPoint(points: Points, t: number, v: number): { points: Points; index: number } {
  const found = points.findIndex((p) => p[0] > t);
  const index = found < 0 ? points.length : found;
  return { points: points.toSpliced(index, 0, [tidy(t), tidy(v)]), index };
}

/**
 * Make a sound `factor` times longer without stretching it: everything drawn
 * in time stays where it was, and the new part is left for echoes to ring in.
 */
export function lengthen(graph: Graph, factor: number): Graph {
  const nodes = graph.nodes.map((n) => {
    if (n.module.type !== "curve") return n;
    const points = n.module.points.map(([t, v]): [number, number] => [tidy(t / factor), v]);
    return { ...n, module: { ...n.module, points } };
  });
  return { ...graph, nodes };
}

/** Volume goes from silent to full; everything else also goes the other way. */
export const curveFloor = (graph: Graph, id: number) => {
  const out = graph.wires.filter((w) => w.from === id);
  return out.length > 0 && out.every((w) => w.port === "level") ? 0 : -1;
};
