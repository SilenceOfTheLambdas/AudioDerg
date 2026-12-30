import { Dices, Lock, LockOpen, Save } from "lucide-react";
import { Button } from "../../design-system/Button.tsx";
import { inputClass } from "../../design-system/Field.tsx";
import { Waveform } from "../../design-system/Waveform.tsx";
import { RATE } from "../../lib/format.ts";
import { useStore } from "../../lib/store.ts";
import { useTransport } from "../../lib/transport.ts";
import { LayerEditor } from "./LayerEditor.tsx";
import { Slider } from "./Slider.tsx";
import { newSeed, presetDefaults, useSfx } from "./store.ts";

const CATEGORIES: Record<string, string> = {
  scifi: "Sci-fi",
  mechanical: "Mechanical",
  impacts: "Impacts",
  environment: "Environment",
  interface: "Interface",
  explosions: "Explosions",
};

const selectClass = "h-7 rounded-md border border-control-border bg-bg px-2";

function Results() {
  const { generation, selected, pinned, saved, select, pin, swap, save } = useSfx();
  const project = useStore((s) => s.app?.project);
  const playhead = usePlayhead(generation ? `variation:${generation.id}:${selected}` : "");
  if (!generation) return null;
  const target = (index: number) => ({ kind: "variation" as const, generation: generation.id, index });
  return (
    <section aria-label="Variations" className="space-y-3 border-t border-border pt-3">
      <Waveform
        target={target(selected)}
        label={`Waveform of variation ${selected + 1}`}
        playhead={playhead}
        className="h-28 w-full rounded-md bg-panel"
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          disabled={!project || saved.includes(selected)}
          title={project ? "Keep this variation in the library" : "Open a project to save sounds"}
          onClick={() => void save(selected)}
        >
          <Save size={14} /> {saved.includes(selected) ? "Saved" : "Save to library"}
        </Button>
        <Button aria-pressed={pinned === selected} onClick={pin}>
          {pinned === selected ? "Unpin A" : "Pin as A"}
        </Button>
        <Button
          disabled={pinned === null || pinned === selected}
          title="Switch to A and back (A key)"
          onClick={() => void swap()}
        >
          A/B
        </Button>
        {pinned !== null && <span className="text-text-muted">A is variation {pinned + 1}</span>}
        {!project && (
          <span className="text-text-muted">These sounds are temporary until saved to a project.</span>
        )}
      </div>
      <ol className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-2">
        {generation.variations.map((variation, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the position is the variation
          <li key={index}>
            <button
              type="button"
              aria-label={`Variation ${index + 1}`}
              aria-pressed={index === selected}
              onClick={() => void select(index)}
              className="w-full rounded-md border border-control-border bg-elevated px-2 py-1 aria-pressed:border-accent-sfx aria-pressed:text-accent-sfx"
            >
              <span className="flex items-baseline justify-between gap-2">
                <span className="font-semibold">
                  {index + 1}
                  {pinned === index && " (A)"}
                  {saved.includes(index) && " ✓"}
                </span>
                <span className="font-mono text-text-muted">{variation.durationSecs.toFixed(2)} s</span>
              </span>
              <Waveform target={target(index)} label="" className="pointer-events-none h-8 w-full" />
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function SoundStudio() {
  const { presets, form, generation, busy, change, choosePreset, editLayers, generate } = useSfx();
  const preset = presets.find((p) => p.id === form.presetId);
  if (!preset) return <p className="p-6 text-text-muted">Loading presets…</p>;
  const defaults = presetDefaults(preset);
  const custom = form.layers !== null;
  const macro = (label: string, key: "intensity" | "texture" | "randomness") => (
    <Slider
      label={label}
      value={form[key]}
      min={0}
      max={100}
      step={1}
      defaultValue={defaults[key]}
      onChange={(v) => change({ [key]: v })}
    />
  );
  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <fieldset className="flex gap-1">
          <legend className="sr-only">Generation mode</legend>
          <Button aria-pressed="true">Procedural</Button>
          <Button disabled title="AI generation arrives in Milestone 4">
            AI
          </Button>
        </fieldset>
        <label className="flex items-center gap-2">
          Category
          <select
            className={selectClass}
            value={preset.category}
            onChange={(e) => choosePreset(presets.find((p) => p.category === e.target.value)?.id ?? "")}
          >
            {[...new Set(presets.map((p) => p.category))].map((category) => (
              <option key={category} value={category}>
                {CATEGORIES[category] ?? category}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2">
          Preset
          <select className={selectClass} value={preset.id} onChange={(e) => choosePreset(e.target.value)}>
            {presets
              .filter((p) => p.category === preset.category)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
        </label>
      </div>

      <div className="grid max-w-4xl gap-x-8 gap-y-2 lg:grid-cols-2">
        <Slider
          label="Duration"
          unit="s"
          log
          value={form.durationSecs}
          min={0.05}
          max={30}
          step={0.01}
          defaultValue={defaults.durationSecs}
          onChange={(durationSecs) => change({ durationSecs })}
        />
        <Slider
          label="Pitch"
          unit="st"
          value={form.pitch}
          min={-24}
          max={24}
          step={1}
          defaultValue={0}
          onChange={(pitch) => change({ pitch })}
        />
        {!custom && macro("Intensity", "intensity")}
        {!custom && macro("Texture", "texture")}
        {macro("Randomness", "randomness")}
        <Slider
          label="Variations"
          value={form.variations}
          min={1}
          max={16}
          step={1}
          defaultValue={8}
          onChange={(variations) => change({ variations })}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2">
          Seed
          <input
            className={`h-7 w-32! font-mono ${inputClass}`}
            inputMode="numeric"
            value={form.seed}
            // A typed seed is meant to be used, so it locks.
            onChange={(e) => {
              const seed = Number(e.target.value.replace(/\D/g, ""));
              if (seed <= 0xffffffff) change({ seed, seedLocked: true });
            }}
          />
        </label>
        <Button
          aria-label="Lock seed"
          aria-pressed={form.seedLocked}
          title={
            form.seedLocked ? "Seed is kept for the next generation" : "Each generation takes a new seed"
          }
          onClick={() => change({ seedLocked: !form.seedLocked })}
        >
          {form.seedLocked ? <Lock size={14} /> : <LockOpen size={14} />}
        </Button>
        <Button
          aria-label="New seed"
          title="New seed"
          onClick={() => change({ seed: newSeed(), seedLocked: true })}
        >
          <Dices size={14} />
        </Button>
        <Button variant="primary" disabled={busy} title="Ctrl+Enter" onClick={() => void generate()}>
          {busy ? "Generating…" : "Generate"}
        </Button>
      </div>

      <div>
        <Button
          variant="ghost"
          aria-expanded={custom}
          title="Edit each layer. Intensity and Texture then no longer apply."
          onClick={() => void editLayers(!custom)}
        >
          {custom ? "▾ Advanced (turn off to restore the preset)" : "▸ Advanced"}
        </Button>
        {form.layers && (
          <div className="mt-2">
            <LayerEditor layers={form.layers} onChange={(layers) => change({ layers })} />
          </div>
        )}
      </div>

      {generation ? (
        <Results />
      ) : (
        <p className="border-t border-border pt-3 text-text-muted">
          Choose a preset and press Generate to hear variations.
        </p>
      )}
    </div>
  );
}

/** The position in frames, if the engine is playing this thing. */
export function usePlayhead(key: string) {
  return useTransport((s) =>
    s.loaded === key && s.state.status !== "stopped" ? Math.round(s.state.positionSecs * RATE) : null,
  );
}
