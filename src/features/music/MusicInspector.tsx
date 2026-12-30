import { Button } from "../../design-system/Button.tsx";
import type { Instrument } from "../../generated/Instrument.ts";
import type { SongClip } from "../../generated/SongClip.ts";
import type { Source } from "../../generated/Source.ts";
import type { SynthPatch } from "../../generated/SynthPatch.ts";
import { RATE } from "../../lib/format.ts";
import { useLibrary } from "../library/store.ts";
import { Slider } from "../sfx/Slider.tsx";
import { changePart, changePattern, findClip, placeClip, trimClip } from "./edit.ts";
import { DRUMS } from "./PatternEditor.tsx";
import { useMusic } from "./store.ts";

const selectClass = "h-7 w-full rounded-md border border-control-border bg-bg px-2";

// label, key, min, max, step, unit, logarithmic
const CONTROLS: [string, Exclude<keyof SynthPatch, "wave">, number, number, number, string, boolean][] = [
  ["Volume", "gain", 0, 1, 0.01, "", false],
  ["Attack", "attack", 0.001, 4, 0.001, "s", true],
  ["Decay", "decay", 0.001, 4, 0.001, "s", true],
  ["Sustain", "sustain", 0, 1, 0.01, "", false],
  ["Release", "release", 0.005, 4, 0.001, "s", true],
  ["Cutoff", "cutoff", 40, 18_000, 1, "Hz", true],
  ["Resonance", "resonance", 0.1, 15, 0.1, "", true],
  ["Sweep", "sweep", 0, 6, 0.1, "oct", false],
  ["Detune", "detune", 0, 100, 1, "ct", false],
  ["Sub", "sub", 0, 1, 0.01, "", false],
  ["Drive", "drive", 0, 10, 0.1, "", false],
];

export function PartDetails() {
  const { song, patternId, part: chosen, presets, edit, set } = useMusic();
  const pattern = song?.patterns.find((p) => p.id === patternId);
  const index = pattern ? Math.min(chosen, pattern.parts.length - 1) : -1;
  const part = pattern?.parts[index];
  if (!pattern || !part) return <p className="p-3 text-text-muted">No instrument selected.</p>;
  const { instrument } = part;
  const change = (next: Instrument, tag?: string, name?: string) =>
    void edit(
      (s) => changePart(s, pattern.id, index, { instrument: next, ...(name !== undefined && { name }) }),
      tag && `${tag}:${pattern.id}:${index}`,
    );
  return (
    <div className="space-y-2 overflow-auto p-3">
      <h3 className="font-semibold">{part.name}</h3>
      {instrument.type === "synth" && (
        <>
          <label className="block text-text-muted">
            Sound
            <select
              className={`${selectClass} text-text`}
              value=""
              onChange={(e) => {
                const preset = presets.find((p) => p.name === e.target.value);
                if (preset) change({ type: "synth", patch: preset.patch }, undefined, preset.name);
              }}
            >
              <option value="">Start from a preset…</option>
              {presets.map((p) => (
                <option key={p.name}>{p.name}</option>
              ))}
            </select>
          </label>
          <label className="block text-text-muted">
            Oscillator
            <select
              className={`${selectClass} text-text`}
              value={instrument.patch.wave}
              onChange={(e) =>
                change({ type: "synth", patch: { ...instrument.patch, wave: e.target.value as Source } })
              }
            >
              <option value="sine">Sine</option>
              <option value="triangle">Triangle</option>
              <option value="square">Square</option>
              <option value="saw">Saw</option>
            </select>
          </label>
          {CONTROLS.map(([label, key, min, max, step, unit, log]) => (
            <Slider
              compact
              key={key}
              label={label}
              value={instrument.patch[key]}
              min={min}
              max={max}
              step={step}
              unit={unit}
              log={log}
              defaultValue={presets.find((p) => p.name === part.name)?.patch[key] ?? instrument.patch[key]}
              onChange={(value) =>
                change({ type: "synth", patch: { ...instrument.patch, [key]: value } }, key)
              }
            />
          ))}
        </>
      )}
      {instrument.type === "drum" && (
        <label className="block text-text-muted">
          Drum
          <select
            className={`${selectClass} text-text`}
            value={instrument.voice}
            onChange={(e) => {
              const drum = DRUMS.find(([v]) => v === e.target.value);
              if (drum) change({ type: "drum", voice: drum[0] }, undefined, drum[1]);
            }}
          >
            {DRUMS.map(([voice, name]) => (
              <option key={voice} value={voice}>
                {name}
              </option>
            ))}
          </select>
        </label>
      )}
      {instrument.type === "sample" && <p className="text-text-muted">A sound from the library.</p>}
      <Button
        onClick={() => {
          set({ part: 0 });
          void edit((s) =>
            changePattern(s, pattern.id, (p) => ({ ...p, parts: p.parts.filter((_, i) => i !== index) })),
          );
        }}
      >
        Remove instrument
      </Button>
    </div>
  );
}

function Seconds({
  label,
  frames,
  onChange,
}: {
  label: string;
  frames: number;
  onChange: (f: number) => void;
}) {
  const shown = (frames / RATE).toFixed(3);
  return (
    <label className="flex items-center justify-between gap-2 text-text-muted">
      {label}
      <span className="flex items-center gap-1">
        <input
          inputMode="decimal"
          key={shown}
          defaultValue={shown}
          onBlur={(e) => {
            const value = Number(e.target.value);
            if (e.target.value !== shown && Number.isFinite(value) && value >= 0) {
              onChange(Math.round(value * RATE));
            }
          }}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          className="h-7 w-24 rounded-md border border-control-border bg-bg px-2 text-right font-mono text-text"
        />
        s
      </span>
    </label>
  );
}

export function ClipDetails() {
  const { song, clipId, edit, duplicate, split, remove } = useMusic();
  const assets = useLibrary((s) => s.library.assets);
  const found = song && findClip(song, clipId);
  if (!song || !found) {
    return <p className="p-3 text-text-muted">Select a clip to change it.</p>;
  }
  const { clip, track } = found;
  const name =
    clip.source.kind === "pattern"
      ? song.patterns.find((p) => p.id === clip.source.id)?.name
      : assets.find((a) => a.id === clip.source.id)?.name;
  const change = (changes: Partial<SongClip>, tag?: string) =>
    void edit((s) => placeClip(s, track.id, { ...clip, ...changes }), tag && `${tag}:${clip.id}`);
  return (
    <div className="space-y-2 overflow-auto p-3">
      <h3 className="font-semibold">{name ?? "Missing source"}</h3>
      <p className="text-text-muted">On {track.name}</p>
      <Seconds label="Start" frames={clip.start} onChange={(start) => change({ start })} />
      <Seconds
        label="Length"
        frames={clip.length}
        onChange={(length) => void edit((s) => trimClip(s, clip.id, "end", clip.start + length))}
      />
      <Seconds
        label="Fade in"
        frames={clip.fadeIn}
        onChange={(f) => change({ fadeIn: Math.min(f, clip.length - clip.fadeOut) })}
      />
      <Seconds
        label="Fade out"
        frames={clip.fadeOut}
        onChange={(f) => change({ fadeOut: Math.min(f, clip.length - clip.fadeIn) })}
      />
      <Slider
        compact
        label="Clip gain"
        value={clip.gainDb}
        min={-60}
        max={24}
        step={0.5}
        unit="dB"
        defaultValue={0}
        onChange={(gainDb) => change({ gainDb }, "clipGain")}
      />
      <div className="flex flex-wrap gap-2">
        <Button title="Ctrl+D" onClick={() => void duplicate()}>
          Duplicate
        </Button>
        <Button title="S, at the playhead" onClick={() => void split()}>
          Split
        </Button>
        <Button title="Delete" onClick={() => void remove()}>
          Delete clip
        </Button>
      </div>
    </div>
  );
}
