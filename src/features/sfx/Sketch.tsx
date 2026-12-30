import type { Module } from "../../generated/Module.ts";
import { curveAt, MODULES, waveAt } from "./graph.ts";

const W = 136;
const H = 36;
const STEPS = 68;

/** Repeatable, so the picture does not flicker. */
const rough = (i: number) => {
  const x = Math.sin(i * 127.1 + 3.7) * 43758.5453;
  return 2 * (x - Math.floor(x)) - 1;
};
const wander = (t: number) => {
  const i = Math.floor(t);
  const p = t - i;
  return rough(i) + (rough(i + 1) - rough(i)) * p * p * (3 - 2 * p);
};

/** The module's shape: height from -1 to 1 for `t` from 0 to 1. */
function shape(module: Module): ((t: number) => number) | null {
  switch (module.type) {
    case "oscillator": {
      const { wave, into, morph, table } = module;
      return (t) => {
        const a = waveAt(wave, table, t * 2);
        return a + (waveAt(into, table, t * 2) - a) * morph;
      };
    }
    case "noise": {
      const calm = { white: 1, pink: 0.45, brown: 0.18 }[module.colour];
      return (t) => (calm === 1 ? rough(Math.round(t * STEPS)) : wander(t * STEPS * calm)) * 0.9;
    }
    case "filter": {
      // Its response, from 20 Hz to 20 kHz.
      const { kind, cutoff, q } = module;
      return (t) => {
        const w = (20 * 1000 ** t) / cutoff;
        const under = Math.hypot(1 - w * w, w / q);
        const gain = (kind === "low" ? 1 : kind === "high" ? w * w : w / q) / under;
        return Math.max(-1, Math.min(1, 0.35 + Math.log10(Math.max(gain, 1e-4)) * 0.75));
      };
    }
    case "drive": {
      const { kind, amount } = module;
      return (t) => {
        const x = Math.sin(t * Math.PI * 4);
        if (kind === "fold") return Math.sin(x * (0.25 + 0.25 * amount) * Math.PI * 2);
        if (kind === "hard") return Math.max(-1, Math.min(1, x * (1 + amount)));
        if (kind === "crush") {
          const steps = Math.max(1, 12 / (1 + amount));
          return Math.round(x * steps) / steps;
        }
        return Math.tanh(x * (1 + amount)) / Math.tanh(1 + amount);
      };
    }
    case "ring":
      return (t) => Math.sin(t * Math.PI * 36) * (1 - module.mix + module.mix * Math.sin(t * Math.PI * 4));
    case "chorus":
      return (t) => 0.8 * module.depth * Math.sin(t * Math.PI * 2 * (1 + module.rate));
    case "curve": {
      const both = module.points.some((p) => p[1] < 0);
      return (t) => (both ? curveAt(module.points, t) : curveAt(module.points, t) * 2 - 1);
    }
    case "lfo": {
      const turns = Math.min(8, Math.max(1, module.rate / 2));
      return (t) => {
        const at = t * turns;
        const p = at - Math.floor(at);
        if (module.shape === "ramp") return 1 - 2 * p;
        if (module.shape === "pulse") return 2 * Math.exp(-6 * p) - 1;
        if (module.shape === "wander") return wander(at);
        if (module.shape === "steps") return rough(Math.floor(at));
        return waveAt(module.shape, [], p);
      };
    }
    default:
      return null;
  }
}

/** Separate strokes, for what repeats or rings. */
function strokes(module: Module): [number, number][] {
  if (module.type === "echo") {
    return Array.from({ length: 8 }, (_, i) => [
      0.04 + i * Math.min(0.13, module.time * 0.45 + 0.03),
      i === 0 ? 1 : module.mix * module.feedback ** (i - 1),
    ]);
  }
  if (module.type === "comb") {
    return Array.from({ length: 14 }, (_, i) => [0.04 + i * 0.068, module.feedback ** i]);
  }
  if (module.type === "room") {
    const fall = 3.5 - 2.8 * module.size;
    return Array.from({ length: 28 }, (_, i) => [
      0.04 + i * 0.034,
      i === 0 ? 1 : (0.25 + 0.75 * module.mix) * Math.exp(-fall * (i / 9)) * (0.75 + 0.25 * rough(i)),
    ]);
  }
  return [];
}

/** What a module does, drawn over how loud it is through the sound. */
export function Sketch({ module, levels }: { module: Module; levels: number[] | undefined }) {
  const line = shape(module);
  const { color } = MODULES[module.type];
  const y = (v: number) => H / 2 - v * (H / 2 - 2);
  // Curves already show their own level.
  const bars = module.type === "curve" || module.type === "lfo" ? [] : (levels ?? []);
  const loudest = Math.max(1, ...bars);
  const alone = !line && strokes(module).length === 0;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden className="block">
      {bars.map((level, i) => {
        const tall = Math.max(1, (level / loudest) * H);
        return (
          <rect
            // biome-ignore lint/suspicious/noArrayIndexKey: the position is the time
            key={i}
            x={(i * W) / bars.length}
            y={(H - tall) / 2}
            width={W / bars.length - 1}
            height={tall}
            fill={color}
            opacity={alone ? 0.85 : 0.22}
          />
        );
      })}
      {strokes(module).map(([t, v]) => (
        <path key={t} d={`M${t * W} ${H - 1}V${H - 1 - v * (H - 4)}`} stroke={color} strokeWidth="2" />
      ))}
      {line && (
        <path
          d={Array.from({ length: STEPS + 1 }, (_, i) => {
            const t = i / STEPS;
            return `${i ? "L" : "M"}${(t * W).toFixed(1)} ${y(line(t)).toFixed(1)}`;
          }).join("")}
          fill="none"
          stroke={color}
          strokeWidth="1.75"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}
