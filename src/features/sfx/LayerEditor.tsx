import { Plus, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { inputClass } from "../../design-system/Field.tsx";
import type { Layer } from "../../generated/Layer.ts";

const MAX_LAYERS = 8;
const SOURCES = ["sine", "triangle", "square", "saw", "white", "pink", "brown"] as const;
const selectClass = "h-7 rounded-md border border-control-border bg-bg px-1";

function Num(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className="flex flex-col gap-0.5 text-text-muted">
      {props.label}
      <input
        inputMode="decimal"
        value={draft ?? String(Number(props.value.toFixed(3)))}
        onChange={(e) => {
          setDraft(e.target.value);
          const typed = Number(e.target.value);
          if (e.target.value.trim() !== "" && typed >= props.min && typed <= props.max) props.onChange(typed);
        }}
        onBlur={() => setDraft(null)}
        className={`h-7 w-20! font-mono text-text ${inputClass}`}
      />
    </label>
  );
}

/** `[time, value]` pairs typed as "0:0, 1:-12". */
export function parsePoints(text: string): [number, number][] | null {
  const parts = text
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  const points = parts.map((p) => p.split(":").map(Number));
  return points.every((p) => p.length === 2 && p.every(Number.isFinite))
    ? (points as [number, number][])
    : null;
}

function Points(props: {
  label: string;
  value: [number, number][];
  onChange: (v: [number, number][]) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className="flex flex-col gap-0.5 text-text-muted">
      {props.label}
      <input
        value={draft ?? props.value.map(([t, v]) => `${t}:${Number(v.toFixed(2))}`).join(", ")}
        placeholder="0:0, 1:-12"
        onChange={(e) => {
          setDraft(e.target.value);
          const points = parsePoints(e.target.value);
          if (points) props.onChange(points);
        }}
        onBlur={() => setDraft(null)}
        className={`h-7 w-48! font-mono text-text ${inputClass}`}
      />
    </label>
  );
}

function Optional(props: { label: string; on: boolean; toggle: (on: boolean) => void; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="flex h-7 w-24 items-center gap-1.5">
        <input type="checkbox" checked={props.on} onChange={(e) => props.toggle(e.target.checked)} />
        {props.label}
      </label>
      {props.on && props.children}
    </div>
  );
}

function LayerFields({ layer, set }: { layer: Layer; set: (changes: Partial<Layer>) => void }) {
  const { filter, drive, lfo } = layer;
  const envelope = (index: number, value: number) =>
    set({ env: layer.env.map((v, i) => (i === index ? value : v)) as Layer["env"] });
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-0.5 text-text-muted">
          Source
          <select
            className={`text-text ${selectClass}`}
            value={layer.source}
            onChange={(e) => set({ source: e.target.value as Layer["source"] })}
          >
            {SOURCES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <Num label="Mix" value={layer.gain} min={0} max={4} onChange={(gain) => set({ gain })} />
        <Num label="Pan" value={layer.pan} min={-1} max={1} onChange={(pan) => set({ pan })} />
        <Num label="Freq Hz" value={layer.freq} min={1} max={20000} onChange={(freq) => set({ freq })} />
        <Num label="Start" value={layer.delay} min={0} max={1} onChange={(delay) => set({ delay })} />
        <Num label="Length" value={layer.length} min={0} max={1} onChange={(length) => set({ length })} />
        <Num
          label="Repeat Hz"
          value={layer.repeat}
          min={0}
          max={200}
          onChange={(repeat) => set({ repeat })}
        />
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <Num label="Attack" value={layer.env[0]} min={0} max={1} onChange={(v) => envelope(0, v)} />
        <Num label="Decay" value={layer.env[1]} min={0} max={1} onChange={(v) => envelope(1, v)} />
        <Num label="Sustain" value={layer.env[2]} min={0} max={1} onChange={(v) => envelope(2, v)} />
        <Num label="Release" value={layer.env[3]} min={0} max={1} onChange={(v) => envelope(3, v)} />
        <Points
          label="Pitch envelope (time:semitones)"
          value={layer.pitch}
          onChange={(pitch) => set({ pitch })}
        />
      </div>
      <Optional
        label="Filter"
        on={filter !== null}
        toggle={(on) =>
          set({ filter: on ? { kind: "low", cutoff: 4000, q: Math.SQRT1_2, sweep: [] } : null })
        }
      >
        {filter && (
          <>
            <select
              aria-label="Filter type"
              className={selectClass}
              value={filter.kind}
              onChange={(e) => set({ filter: { ...filter, kind: e.target.value as typeof filter.kind } })}
            >
              <option value="low">Low-pass</option>
              <option value="high">High-pass</option>
              <option value="band">Band-pass</option>
            </select>
            <Num
              label="Cutoff Hz"
              value={filter.cutoff}
              min={10}
              max={20000}
              onChange={(cutoff) => set({ filter: { ...filter, cutoff } })}
            />
            <Num
              label="Resonance"
              value={filter.q}
              min={0.1}
              max={30}
              onChange={(q) => set({ filter: { ...filter, q } })}
            />
            <Points
              label="Sweep (time:octaves)"
              value={filter.sweep}
              onChange={(sweep) => set({ filter: { ...filter, sweep } })}
            />
          </>
        )}
      </Optional>
      <Optional
        label="Distortion"
        on={drive !== null}
        toggle={(on) => set({ drive: on ? { kind: "soft", amount: 2 } : null })}
      >
        {drive && (
          <>
            <select
              aria-label="Distortion type"
              className={selectClass}
              value={drive.kind}
              onChange={(e) => set({ drive: { ...drive, kind: e.target.value as typeof drive.kind } })}
            >
              <option value="soft">Soft clip</option>
              <option value="hard">Hard clip</option>
              <option value="crush">Bit crush</option>
            </select>
            <Num
              label="Amount"
              value={drive.amount}
              min={0}
              max={20}
              onChange={(amount) => set({ drive: { ...drive, amount } })}
            />
          </>
        )}
      </Optional>
      <Optional
        label="LFO"
        on={lfo !== null}
        toggle={(on) => set({ lfo: on ? { rate: 6, pitch: 1, amp: 0 } : null })}
      >
        {lfo && (
          <>
            <Num
              label="Rate Hz"
              value={lfo.rate}
              min={0}
              max={200}
              onChange={(rate) => set({ lfo: { ...lfo, rate } })}
            />
            <Num
              label="Pitch st"
              value={lfo.pitch}
              min={-48}
              max={48}
              onChange={(pitch) => set({ lfo: { ...lfo, pitch } })}
            />
            <Num
              label="Tremolo"
              value={lfo.amp}
              min={0}
              max={1}
              onChange={(amp) => set({ lfo: { ...lfo, amp } })}
            />
          </>
        )}
      </Optional>
    </div>
  );
}

export function LayerEditor({ layers, onChange }: { layers: Layer[]; onChange: (layers: Layer[]) => void }) {
  return (
    <div className="space-y-3">
      {layers.map((layer, index) => (
        <fieldset
          // biome-ignore lint/suspicious/noArrayIndexKey: layers are identified by position
          key={`${index}-${layers.length}`}
          className="rounded-lg border border-border p-3"
        >
          <legend className="px-1 font-semibold">Layer {index + 1}</legend>
          <LayerFields
            layer={layer}
            set={(changes) => onChange(layers.map((l, i) => (i === index ? { ...l, ...changes } : l)))}
          />
          <Button
            variant="ghost"
            disabled={layers.length === 1}
            onClick={() => onChange(layers.filter((_, i) => i !== index))}
          >
            <Trash2 size={14} /> Remove layer {index + 1}
          </Button>
        </fieldset>
      ))}
      <Button
        disabled={layers.length >= MAX_LAYERS}
        onClick={() => {
          const last = layers.at(-1);
          if (last) onChange([...layers, structuredClone(last)]);
        }}
      >
        <Plus size={14} /> Add layer
      </Button>
    </div>
  );
}
