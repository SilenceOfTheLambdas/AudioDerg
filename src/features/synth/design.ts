import type { Graph } from "../../generated/Graph.ts";
import type { Module } from "../../generated/Module.ts";
import type { Port } from "../../generated/Port.ts";
import type { Sound } from "../sfx/store.ts";

export const controls = {
  length: ["Duration", 0.5, 30, 0.1, " s"],
  frequency: ["Base pitch", 40, 320, 1, " Hz"],
  rise: ["Pitch travel", -24, 36, 1, " st"],
  sweep: ["Filter travel", -6, 6, 0.1, " oct"],
  air: ["Noise", 0, 100, 1, "%"],
  width: ["Spread", 0, 100, 1, "%"],
  space: ["Reverb", 0, 100, 1, "%"],
} as const;

export type Trait = keyof typeof controls;
export type Design = Record<Trait, number> & { kind: "Riser" | "Sweep" | "Drone"; seed: number };
export const starters: [Design, Design, Design] = [
  { kind: "Riser", length: 4, frequency: 110, rise: 24, sweep: 5, air: 33, width: 50, space: 22, seed: 17 },
  { kind: "Sweep", length: 2, frequency: 196, rise: -7, sweep: -5, air: 92, width: 25, space: 38, seed: 43 },
  { kind: "Drone", length: 12, frequency: 55, rise: 0, sweep: 0, air: 6, width: 75, space: 58, seed: 71 },
];

/** Each sibling leans towards a different parent. Mutation is a percentage
 * of the control range, with a smaller excursion for duration. */
export function breed(a: Design, b: Design, seed: number, mutation: number): Design[] {
  let state = (seed ^ Math.imul(a.seed, 2654435761) ^ Math.imul(b.seed, 2246822519)) >>> 0;
  const random = () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  return [0.2, 0.4, 0.6, 0.8].map((mix, index) => {
    const child = { ...(mix < 0.5 ? a : b), seed: (seed + index + 1) >>> 0 };
    for (const key of Object.keys(controls) as Trait[]) {
      const [, min, max, step] = controls[key];
      const offset = (2 * random() - 1) * (mutation / 100) * (max - min) * (key === "length" ? 0.2 : 1);
      const value = a[key] * (1 - mix) + b[key] * mix + offset;
      child[key] = Number(Math.max(min, Math.min(max, Math.round(value / step) * step)).toFixed(1));
    }
    return child;
  });
}

/** The same editable graph drives preview, library saves and the Sound FX canvas. */
export function designSound(d: Design): Sound {
  const graph: Graph = { nodes: [], wires: [] };
  function node(x: number, y: number, module: Module) {
    const id = graph.nodes.length + 1;
    graph.nodes.push({ id, x: x * 208, y: y * 138, module });
    return id;
  }
  function wire(from: number, to: number, port: Port = "in", amount = 1) {
    graph.wires.push({ from, to, port, amount });
  }
  const drone = d.kind === "Drone";
  const riser = d.kind === "Riser";
  const air = d.air / 100;
  const width = d.width / 100;
  const tone = node(0, 0, {
    type: "oscillator",
    wave: "saw",
    into: "sine",
    morph: drone ? 0.64 : 0.16,
    freq: d.frequency,
    voices: 3,
    detune: 26 * width,
    width,
    drift: 6 * width,
    table: [],
  });
  const noise = node(0, 1, { type: "noise", colour: drone ? "pink" : "white" });
  const body = node(1, 0, { type: "level", gain: 0.7 * (1 - air), pan: 0 });
  const hiss = node(1, 1, { type: "level", gain: 0.85 * air, pan: 0 });
  wire(tone, body);
  wire(noise, hiss);
  const filter = node(2, 0, {
    type: "filter",
    kind: d.kind === "Sweep" ? "band" : "low",
    cutoff: (drone ? 550 : 1500) * 2 ** (-d.sweep / 2),
    q: drone ? 0.85 : 2,
  });
  wire(body, filter);
  wire(hiss, filter);
  const motion = node(1, 2, {
    type: "curve",
    points: [
      [0, 0],
      [0.5, riser ? 0.28 : 0.5],
      [1, 1],
    ],
  });
  wire(motion, tone, "pitch", d.rise);
  wire(motion, filter, "cutoff", d.sweep);
  if (drone) {
    const sway = node(2, 2, { type: "lfo", shape: "sine", rate: 0.18 });
    wire(sway, filter, "cutoff", 1.1);
    const fifth = node(0, 2, {
      type: "oscillator",
      wave: "triangle",
      into: "sine",
      morph: 0.25,
      freq: d.frequency * 1.5,
      voices: 2,
      detune: 12 * width,
      width,
      drift: 4,
      table: [],
    });
    wire(motion, fifth, "pitch", d.rise);
    wire(fifth, body);
  }
  const volume = node(3, 0, { type: "level", gain: 1, pan: 0 });
  const envelope = node(3, 1, {
    type: "curve",
    points: riser
      ? [
          [0, 0],
          [0.45, 0.25],
          [0.96, 1],
          [1, 0],
        ]
      : drone
        ? [
            [0, 0],
            [0.12, 0.8],
            [0.6, 1],
            [0.86, 0.8],
            [1, 0],
          ]
        : [
            [0, 0],
            [0.18, 1],
            [0.65, 0.72],
            [1, 0],
          ],
  });
  wire(filter, volume);
  wire(envelope, volume, "level");
  const room = node(4, 0, { type: "room", size: drone ? 0.85 : 0.55, damp: 0.4, mix: d.space / 125 });
  wire(volume, room);
  const output = node(5, 0, {
    type: "output",
    gain: 1,
    drive: 0,
    start: 0,
    end: 1,
    fadeIn: 0.005,
    fadeOut: riser ? 0.025 : 0.06,
    blend: 0,
    reverse: false,
  });
  wire(room, output);
  return { graph, durationSecs: d.length, seed: d.seed, presetId: "", pitch: 0, randomness: 25 };
}
