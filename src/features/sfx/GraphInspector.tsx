import { Copy, Dices, Trash2, X } from "lucide-react";
import { type ReactNode, useRef } from "react";
import { Button } from "../../design-system/Button.tsx";
import type { Graph } from "../../generated/Graph.ts";
import type { Module } from "../../generated/Module.ts";
import type { Node } from "../../generated/Node.ts";
import type { Port } from "../../generated/Port.ts";
import type { Wire } from "../../generated/Wire.ts";
import { useLibrary } from "../library/store.ts";
import {
  changeModule,
  depthOf,
  drawnFrom,
  duplicateNode,
  findNode,
  type Kind,
  lengthen,
  MODULES,
  nodeName,
  type Of,
  portName,
  refusal,
  setDepth,
  unjoin,
  wireKey,
} from "./graph.ts";
import { Knob, Slider } from "./Slider.tsx";
import { gesture, newSeed, presetDefaults, useSfx } from "./store.ts";

// label, key, min, max, step, unit, travel
type Control = [string, string, number, number, number, string?, ("log" | "centred")?];

const MIX: Control = ["Mix", "mix", 0, 1, 0.01];
const CONTROLS: Partial<Record<Kind, Control[]>> = {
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

const WAVES = { sine: "Sine", triangle: "Triangle", square: "Square", saw: "Saw", drawn: "Drawn" };
const CHOICES: Partial<Record<Kind, [string, string, Record<string, string>][]>> = {
  oscillator: [
    ["Wave", "wave", WAVES],
    ["Morphs into", "into", WAVES],
  ],
  noise: [["Colour", "colour", { white: "White", pink: "Pink", brown: "Brown" }]],
  filter: [
    ["Keeps", "kind", { low: "Lows (low-pass)", high: "Highs (high-pass)", band: "A band (band-pass)" }],
  ],
  drive: [["Shape", "kind", { soft: "Soft clip", hard: "Hard clip", crush: "Bit crush", fold: "Wave fold" }]],
  lfo: [
    [
      "Shape",
      "shape",
      {
        sine: "Sine",
        triangle: "Triangle",
        square: "Square",
        ramp: "Ramp down",
        pulse: "Pulse",
        wander: "Wander (random, smooth)",
        steps: "Steps (random)",
      },
    ],
  ],
};

/** Seconds the ring-out button adds. */
const TAIL = 0.5;

/** One cycle of a wave, drawn with the pointer. */
function DrawnWave({ id, table }: { id: number; table: number[] }) {
  const editGraph = useSfx((s) => s.editGraph);
  const last = useRef<{ i: number; v: number; tag: string } | null>(null);
  const draw = (event: React.PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const share = (event.clientX - box.left) / box.width;
    const i = Math.min(table.length - 1, Math.max(0, Math.floor(share * table.length)));
    const v = Math.min(1, Math.max(-1, 1 - ((event.clientY - box.top) / box.height) * 2));
    const from = last.current ?? { i, v, tag: gesture() };
    last.current = { i, v, tag: from.tag };
    const next = [...table];
    // Fill in what a fast stroke jumped over.
    const steps = Math.max(1, Math.abs(i - from.i));
    for (let s = 0; s <= steps; s++) {
      const at = Math.round(from.i + ((i - from.i) * s) / steps);
      next[at] = Number((from.v + ((v - from.v) * s) / steps).toFixed(3));
    }
    editGraph((g) => changeModule(g, id, { table: next }), { tag: from.tag });
  };
  const y = (v: number) => 40 - v * 36;
  return (
    <div>
      <p className="mb-1 text-text-muted">Draw the wave</p>
      <svg
        viewBox={`0 0 ${table.length} 80`}
        preserveAspectRatio="none"
        role="img"
        aria-label="Drawn wave"
        className="h-24 w-full cursor-crosshair touch-none rounded-xl bg-canvas"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          last.current = null;
          draw(event);
        }}
        onPointerMove={(event) => last.current && draw(event)}
        onPointerUp={() => {
          last.current = null;
        }}
      >
        <path d={`M0 40H${table.length}`} stroke="var(--color-border)" vectorEffect="non-scaling-stroke" />
        <path
          d={table.map((v, i) => `${i ? "L" : "M"}${i + 0.5} ${y(v)}`).join("")}
          fill="none"
          stroke="var(--color-voice-1)"
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <div className="mt-1.5 flex gap-1">
        {(["sine", "triangle", "square", "saw"] as const).map((wave) => (
          <Button
            key={wave}
            className="h-7 flex-1 px-0"
            title={`Start again from a ${wave}`}
            onClick={() => editGraph((g) => changeModule(g, id, { table: drawnFrom(wave, []) }))}
          >
            {WAVES[wave]}
          </Button>
        ))}
      </div>
    </div>
  );
}

function Settings({ node }: { node: Node }) {
  const { editGraph, edit } = useSfx();
  const secs = useSfx((s) => s.sound?.durationSecs ?? 0);
  const assets = useLibrary((s) => s.library.assets);
  const { id, module } = node;
  const values = module as unknown as Record<string, number | string>;
  const usual = MODULES[module.type].fresh() as unknown as Record<string, number>;
  const change = (changes: Record<string, unknown>, tag?: string) =>
    editGraph((g) => changeModule(g, id, changes as Partial<Module>), { tag: tag && `${tag}:${id}` });
  const choose = (key: string, value: string) => {
    if (module.type === "oscillator" && value === "drawn" && module.table.length === 0) {
      // Something to draw over: the wave that was there.
      const from = key === "wave" ? module.wave : module.into;
      return change({ [key]: value, table: drawnFrom(from, []) });
    }
    change({ [key]: value });
  };
  const drawn = module.type === "oscillator" && (module.wave === "drawn" || module.into === "drawn");
  return (
    <>
      {module.type === "sample" && (
        <label className="block text-text-muted">
          Sound
          <select
            className="control w-full"
            value={module.assetId}
            onChange={(e) => change({ assetId: e.target.value })}
          >
            {!assets.some((a) => a.id === module.assetId) && (
              <option value={module.assetId}>Not in this project</option>
            )}
            {assets
              .filter((a) => !a.missing)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
          </select>
        </label>
      )}
      {(CHOICES[module.type] ?? []).map(([text, key, options]) => (
        <label key={key} className="block text-text-muted">
          {text}
          <select
            className="control w-full"
            value={String(values[key])}
            onChange={(e) => choose(key, e.target.value)}
          >
            {Object.entries(options).map(([value, name]) => (
              <option key={value} value={value}>
                {name}
              </option>
            ))}
          </select>
        </label>
      ))}
      {drawn && <DrawnWave id={id} table={(module as Of<"oscillator">).table} />}
      <div className="grid grid-cols-3 justify-items-center gap-y-3 pt-1 empty:hidden">
        {(CONTROLS[module.type] ?? []).map(([text, key, min, max, step, unit, travel]) => (
          <Knob
            key={key}
            label={text}
            color={module.type === "output" ? "var(--accent)" : MODULES[module.type].color}
            value={Number(values[key])}
            min={min}
            max={max}
            step={step}
            unit={unit}
            log={travel === "log"}
            centred={travel === "centred"}
            defaultValue={usual[key] ?? min}
            onChange={(value) => change({ [key]: value }, key)}
          />
        ))}
      </div>
      {module.type === "sample" && (
        <Button aria-pressed={module.looped} onClick={() => change({ looped: !module.looped })}>
          Repeat the sample
        </Button>
      )}
      {(module.type === "echo" || module.type === "room" || module.type === "comb") && (
        <Button
          className="w-full"
          disabled={secs + TAIL > 30}
          title="Makes the sound longer without stretching it"
          onClick={() =>
            edit((s) => ({
              ...s,
              durationSecs: Number((s.durationSecs + TAIL).toFixed(2)),
              graph: lengthen(s.graph, (s.durationSecs + TAIL) / s.durationSecs),
            }))
          }
        >
          Add {TAIL} s for it to ring out
        </Button>
      )}
      {module.type === "curve" && (
        <p className="text-text-muted">
          Drawn below, over the waveform: click to add a point, drag to move it, double-click to remove it.
        </p>
      )}
    </>
  );
}

function DepthRow({ graph, wire, text }: { graph: Graph; wire: Wire; text: string }) {
  const { editGraph } = useSfx();
  const target = findNode(graph, wire.to);
  if (!target) return null;
  const { limit, step, unit, usual } = depthOf(target.module, wire.port);
  return (
    <li className="rounded-xl bg-bg p-2.5">
      <div className="flex items-start gap-1">
        <div className="min-w-0 flex-1">
          {wire.port === "in" ? (
            <p className="py-1.5">{text}</p>
          ) : (
            <Slider
              label={text}
              value={wire.amount}
              min={-limit}
              max={limit}
              step={step}
              unit={unit}
              centred
              defaultValue={usual}
              onChange={(v) =>
                editGraph((g) => setDepth(g, wireKey(wire), v), { tag: `depth:${wireKey(wire)}` })
              }
            />
          )}
        </div>
        <Button
          variant="ghost"
          aria-label={`Disconnect ${text}`}
          title="Disconnect"
          className="px-0"
          onClick={() => editGraph((g) => unjoin(g, wireKey(wire)))}
        >
          <X size={14} />
        </Button>
      </div>
    </li>
  );
}

function Connections({ graph, node }: { graph: Graph; node: Node }) {
  const { editGraph } = useSfx();
  const place = (id: number, port: Port) => {
    const target = findNode(graph, id);
    if (!target) return "";
    return port === "in"
      ? nodeName(graph, id)
      : `${nodeName(graph, id)} ${portName(target.module, port).toLowerCase()}`;
  };
  const incoming = graph.wires.filter((w) => w.to === node.id);
  const outgoing = graph.wires.filter((w) => w.from === node.id);
  const options = graph.nodes.flatMap((n) =>
    MODULES[n.module.type].ports
      .filter((port) => refusal(graph, node.id, n.id, port) === null)
      .map((port) => ({ to: n.id, port, text: place(n.id, port) })),
  );
  const list = (title: string, wires: Wire[], text: (wire: Wire) => string): ReactNode =>
    wires.length > 0 && (
      <div>
        <h4 className="mb-1.5 text-text-muted">{title}</h4>
        <ul className="space-y-1.5">
          {wires.map((wire) => (
            <DepthRow key={wireKey(wire)} graph={graph} wire={wire} text={text(wire)} />
          ))}
        </ul>
      </div>
    );
  return (
    <>
      {list("Goes to", outgoing, (w) => place(w.to, w.port))}
      {list("Comes from", incoming, (w) =>
        w.port === "in"
          ? nodeName(graph, w.from)
          : `${nodeName(graph, w.from)} to ${portName(node.module, w.port).toLowerCase()}`,
      )}
      {node.module.type !== "output" && (
        <select
          aria-label="Connect to"
          className="control w-full"
          value=""
          disabled={options.length === 0}
          onChange={(e) => {
            const choice = options[Number(e.target.value)];
            const target = choice && findNode(graph, choice.to);
            if (!choice || !target) return;
            const amount = choice.port === "in" ? 1 : depthOf(target.module, choice.port).usual;
            const wire = { from: node.id, to: choice.to, port: choice.port, amount };
            editGraph((g) => ({ ...g, wires: [...g.wires, wire] }));
          }}
        >
          <option value="">Connect to…</option>
          {options.map((o, i) => (
            <option key={`${o.to}-${o.port}`} value={i}>
              {o.text}
            </option>
          ))}
        </select>
      )}
    </>
  );
}

function SoundSettings() {
  const { sound, form, presets, generation, selected, edit, change } = useSfx();
  if (!sound) return null;
  const preset = presets.find((p) => p.id === sound.presetId);
  const defaults = preset ? presetDefaults(preset) : { durationSecs: 1, randomness: 25 };
  const made = generation?.variations[selected];
  const rows = made && [
    ["Length", `${made.durationSecs.toFixed(2)} s`],
    ["Peak", `${made.peakDb.toFixed(1)} dBFS`],
    ["Peak guard", made.limitedDb > 0 ? `−${made.limitedDb.toFixed(1)} dB` : "Not needed"],
  ];
  return (
    <>
      <div className="grid grid-cols-3 justify-items-center gap-y-3 pt-1">
        <Knob
          label="Duration"
          unit="s"
          log
          value={sound.durationSecs}
          min={0.05}
          max={30}
          step={0.01}
          defaultValue={defaults.durationSecs}
          onChange={(durationSecs) => edit((s) => ({ ...s, durationSecs }), { tag: "duration" })}
        />
        <Knob
          label="Pitch"
          unit="st"
          centred
          color="var(--color-voice-4)"
          value={sound.pitch}
          min={-24}
          max={24}
          step={0.1}
          defaultValue={0}
          onChange={(pitch) => edit((s) => ({ ...s, pitch }), { tag: "pitch" })}
        />
      </div>
      <h4 className="pt-1 text-text-muted">Variations</h4>
      <div className="grid grid-cols-3 justify-items-center gap-y-3">
        <Knob
          label="How many"
          color="var(--color-text-muted)"
          value={form.variations}
          min={2}
          max={16}
          step={1}
          defaultValue={8}
          onChange={(variations) => change({ variations })}
        />
        <Knob
          label="Difference"
          color="var(--color-voice-5)"
          value={sound.randomness}
          min={0}
          max={100}
          step={1}
          defaultValue={defaults.randomness}
          onChange={(randomness) => edit((s) => ({ ...s, randomness }), { tag: "randomness", silent: true })}
        />
      </div>
      <div className="flex items-end gap-2">
        <label className="min-w-0 flex-1 text-text-muted">
          Seed
          <input
            className="control w-full"
            inputMode="numeric"
            value={sound.seed}
            onChange={(e) => {
              const seed = Number(e.target.value.replace(/\D/g, ""));
              if (seed <= 0xffffffff) edit((s) => ({ ...s, seed }), { tag: "seed" });
            }}
          />
        </label>
        <Button
          aria-label="New seed"
          title="Other noise and random movement"
          onClick={() => edit((s) => ({ ...s, seed: newSeed() }))}
        >
          <Dices size={14} />
        </Button>
      </div>
      {rows && (
        <dl className="space-y-1 pt-1">
          {rows.map(([term, value]) => (
            <div key={term} className="flex justify-between gap-2">
              <dt className="text-text-muted">{term}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </>
  );
}

export function GraphInspector() {
  const { sound, picked, pick, editGraph, removePicked } = useSfx();
  const graph = sound?.graph;
  if (!graph) return <p className="px-4 pt-1 text-text-muted">Loading the sound…</p>;
  const node = picked && "node" in picked ? findNode(graph, picked.node) : undefined;
  const wire = picked && "wire" in picked ? graph.wires.find((w) => wireKey(w) === picked.wire) : undefined;
  const target = wire && findNode(graph, wire.to);
  return (
    <div className="space-y-3 overflow-auto px-4 pt-1 pb-4">
      {node ? (
        <div key={node.id} className="space-y-3">
          <div className="flex items-center gap-2">
            <span className="size-2.5 rounded-full" style={{ background: MODULES[node.module.type].color }} />
            <h3 className="flex-1 font-semibold">{nodeName(graph, node.id)}</h3>
            {node.module.type !== "output" && (
              <>
                <Button
                  variant="ghost"
                  aria-label="Duplicate module"
                  title="Duplicate"
                  className="px-0"
                  onClick={() => {
                    let made = node.id;
                    editGraph((g) => {
                      const added = duplicateNode(g, node.id);
                      made = added.id;
                      return added.graph;
                    });
                    pick({ node: made });
                  }}
                >
                  <Copy size={14} />
                </Button>
                <Button
                  variant="ghost"
                  aria-label="Remove module"
                  title="Remove (Delete)"
                  className="px-0"
                  onClick={removePicked}
                >
                  <Trash2 size={14} />
                </Button>
              </>
            )}
          </div>
          <Settings node={node} />
          <Connections graph={graph} node={node} />
        </div>
      ) : wire && target ? (
        <>
          <h3 className="font-semibold">Wire from {nodeName(graph, wire.from)}</h3>
          <ul>
            <DepthRow
              graph={graph}
              wire={wire}
              text={
                wire.port === "in"
                  ? `Sound into ${nodeName(graph, wire.to)}`
                  : `${nodeName(graph, wire.to)} ${portName(target.module, wire.port).toLowerCase()}`
              }
            />
          </ul>
        </>
      ) : (
        <>
          <h3 className="font-semibold">Whole sound</h3>
          <SoundSettings />
        </>
      )}
    </div>
  );
}
