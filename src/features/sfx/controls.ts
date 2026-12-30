import type { Kind } from "./graph.ts";

// label, key, min, max, step, unit, travel
type Control = [string, string, number, number, number, string?, ("log" | "centred")?];

const MIX: Control = ["Mix", "mix", 0, 1, 0.01];
export const CONTROLS: Partial<Record<Kind, Control[]>> = {
  oscillator: [
    ["Pitch", "freq", 20, 8000, 0.1, "Hz", "log"],
    ["Morph", "morph", 0, 1, 0.01],
    ["Voices", "voices", 1, 7, 1],
    ["Detune", "detune", 0, 100, 1, "ct"],
    ["Width", "width", 0, 1, 0.01],
    ["Drift", "drift", 0, 50, 1, "ct"],
  ],
  sample: [
    ["Pitch", "pitch", -24, 24, 0.1, "st", "centred"],
    ["Start", "start", 0, 1, 0.01],
  ],
  filter: [
    ["Cutoff", "cutoff", 20, 20_000, 1, "Hz", "log"],
    ["Resonance", "q", 0.1, 30, 0.1, "", "log"],
  ],
  drive: [["Amount", "amount", 0, 20, 0.1], MIX, ["Level", "level", 0, 2, 0.01]],
  ring: [["Pitch", "freq", 1, 8000, 0.1, "Hz", "log"], MIX],
  comb: [["Pitch", "freq", 20, 4000, 0.1, "Hz", "log"], ["Ringing", "feedback", 0, 0.98, 0.01], MIX],
  level: [
    ["Volume", "gain", 0, 2, 0.01],
    ["Pan", "pan", -1, 1, 0.01, "", "centred"],
  ],
  chorus: [["Speed", "rate", 0.05, 8, 0.01, "Hz", "log"], ["Depth", "depth", 0, 1, 0.01], MIX],
  echo: [
    ["Time", "time", 0.01, 2, 0.001, "s", "log"],
    ["Repeats", "feedback", 0, 0.95, 0.01],
    ["Tone", "tone", 200, 20_000, 1, "Hz", "log"],
    MIX,
  ],
  room: [["Size", "size", 0, 1, 0.01], ["Softness", "damp", 0, 1, 0.01], MIX],
  lfo: [["Speed", "rate", 0.05, 100, 0.01, "Hz", "log"]],
  output: [
    ["Volume", "gain", 0, 2, 0.01],
    ["Drive", "drive", 0, 20, 0.1],
    ["Fade in", "fadeIn", 0, 1, 0.01],
    ["Fade out", "fadeOut", 0, 1, 0.01],
    ["Loop blend", "blend", 0, 0.5, 0.01],
  ],
};
