import { Dices, Lock, LockOpen, Save, Shuffle, Waypoints } from "lucide-react";
import { useEffect } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Segmented } from "../../design-system/Segmented.tsx";
import { Waveform } from "../../design-system/Waveform.tsx";
import { RATE } from "../../lib/format.ts";
import { useStore } from "../../lib/store.ts";
import { useTransport } from "../../lib/transport.ts";
import { Mark, SelectionActions } from "../export/Selection.tsx";
import { useSoundSelection } from "../export/variations.ts";
import { Designer } from "../synth/Designer.tsx";
import { CurvePanel } from "./CurvePanel.tsx";
import { GraphEditor } from "./GraphEditor.tsx";
import { Knob } from "./Slider.tsx";
import { newSeed, presetDefaults, useSfx } from "./store.ts";

const CATEGORIES: Record<string, string> = {
  scifi: "Sci-fi",
  mechanical: "Mechanical",
  impacts: "Impacts",
  environment: "Environment",
  interface: "Interface",
  explosions: "Explosions",
};

/** Save the variation in front, and compare it with another. */
function Keep() {
  const { generation, selected, pinned, pin, swap } = useSfx();
  const { saved, saving, save } = useSoundSelection();
  const project = useStore((s) => s.app?.project);
  return (
    <>
      <Button
        variant="primary"
        disabled={!project || !generation || saving || Boolean(saved[selected])}
        title={project ? "Keep this sound in the library" : "Open a project to save sounds"}
        onClick={() => void save(selected)}
      >
        <Save size={14} /> {saved[selected] ? "Saved" : "Save"}
      </Button>
      {generation && generation.variations.length > 1 && (
        <>
          <Button aria-pressed={pinned === selected} title="Keep this one to compare with" onClick={pin}>
            Pin A
          </Button>
          <Button
            disabled={pinned === null || pinned === selected}
            title="Switch to A and back (A key)"
            onClick={() => void swap()}
          >
            A/B
          </Button>
        </>
      )}
    </>
  );
}

function Results() {
  const { generation, selected, pinned, select } = useSfx();
  const { saved, marked } = useSoundSelection();
  const project = useStore((s) => s.app?.project);
  const playhead = usePlayhead(generation ? `variation:${generation.id}:${selected}` : "");
  if (!generation) return null;
  const target = (index: number) => ({ kind: "variation" as const, generation: generation.id, index });
  return (
    <section aria-label="Variations" className="space-y-3">
      <Waveform
        target={target(selected)}
        label={`Waveform of variation ${selected + 1}`}
        playhead={playhead}
        className="dots h-36 w-full rounded-2xl"
      />
      <div className="flex flex-wrap items-center gap-2">
        <Keep />
        <SelectionActions useSelection={useSoundSelection} />
        {pinned !== null && <span className="text-text-muted">A is variation {pinned + 1}</span>}
        {!project && (
          <span className="text-text-muted">These sounds are temporary until saved to a project.</span>
        )}
      </div>
      <ol className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-2">
        {generation.variations.map((variation, index) => (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: the position is the variation
            key={index}
            className={`relative rounded-xl ${marked.includes(index) ? "bg-accent/10 ring-1 ring-accent/60" : "bg-panel"}`}
          >
            {generation.variations.length > 1 && (
              <div className="absolute top-0.5 left-0.5">
                <Mark useSelection={useSoundSelection} index={index} />
              </div>
            )}
            <button
              type="button"
              aria-label={`Variation ${index + 1}`}
              aria-pressed={index === selected}
              onClick={() => void select(index)}
              className="w-full rounded-xl px-3 py-2 hover:bg-text/5 aria-pressed:outline-2 aria-pressed:outline-accent"
            >
              <span className="flex items-baseline justify-between gap-2 pl-6">
                <span className="font-semibold">
                  {index + 1}
                  {pinned === index && " (A)"}
                  {saved[index] && " ✓"}
                </span>
                <span className="text-text-muted">{variation.durationSecs.toFixed(2)} s</span>
              </span>
              <Waveform
                target={target(index)}
                label=""
                color={index === selected ? undefined : "#7d8189"}
                className="pointer-events-none h-8 w-full"
              />
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}

function QuickStudio() {
  const { presets, form, generation, busy, change, choosePreset, generate, openInGraph } = useSfx();
  const preset = presets.find((p) => p.id === form.presetId);
  if (!preset) return <p className="p-6 text-text-muted">Loading presets…</p>;
  const defaults = presetDefaults(preset);
  const macro = (label: string, key: "intensity" | "texture" | "randomness", color: string) => (
    <Knob
      color={color}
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
    <div className="flex flex-col gap-4 px-4 pt-1 pb-4">
      <div className="flex flex-wrap items-center gap-3">
        <ModeSwitch />
        <label className="flex items-center gap-2">
          Category
          <select
            className="control"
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
          <select className="control" value={preset.id} onChange={(e) => choosePreset(e.target.value)}>
            {presets
              .filter((p) => p.category === preset.category)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
        </label>
        <div className="flex-1" />
        <label className="flex items-center gap-2">
          Seed
          <input
            className="control w-32"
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

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-panel px-4 py-3">
        <Knob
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
        <Knob
          label="Pitch"
          centred
          color="var(--color-voice-4)"
          unit="st"
          value={form.pitch}
          min={-24}
          max={24}
          step={1}
          defaultValue={0}
          onChange={(pitch) => change({ pitch })}
        />
        {macro("Intensity", "intensity", "var(--color-voice-2)")}
        {macro("Texture", "texture", "var(--color-voice-3)")}
        {macro("Randomness", "randomness", "var(--color-voice-5)")}
        <Knob
          label="Variations"
          color="var(--color-text-muted)"
          value={form.variations}
          min={1}
          max={16}
          step={1}
          defaultValue={8}
          onChange={(variations) => change({ variations })}
        />
        <div className="flex-1" />
        <Button
          title="Open the variation in front, or the preset as it is set, in the graph editor"
          onClick={() => void openInGraph()}
        >
          <Waypoints size={14} /> Open in graph
        </Button>
      </div>

      {generation ? (
        <Results />
      ) : (
        <p className="dots grid h-56 place-items-center rounded-2xl text-text-muted">
          Choose a preset and press Generate to hear variations.
        </p>
      )}
    </div>
  );
}

const NUMBERS =
  "h-7 w-6 rounded-full text-text-muted hover:text-text aria-pressed:bg-text aria-pressed:text-bg";

function GraphStudio() {
  const { presets, sound, generation, selected, pinned, autoPlay } = useSfx();
  const { saved, marked } = useSoundSelection();
  const { startFrom, generate, select, setAutoPlay } = useSfx();
  if (!sound) return <p className="p-6 text-text-muted">Loading the sound…</p>;
  const variations = generation?.variations ?? [];
  return (
    <div className="flex h-full min-h-[26rem] flex-col gap-2 px-4 pt-1 pb-1">
      <div className="flex flex-wrap items-center gap-2">
        <ModeSwitch />
        <select
          aria-label="Start from"
          title="Start from a preset. Undo brings your graph back."
          className="control w-36"
          value={sound.presetId || "custom"}
          onChange={(e) => void startFrom(e.target.value)}
        >
          <option disabled value="custom">
            Custom graph
          </option>
          <option value="">Blank</option>
          {[...new Set(presets.map((p) => p.category))].map((category) => (
            <optgroup key={category} label={CATEGORIES[category] ?? category}>
              {presets
                .filter((p) => p.category === category)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
        <Button
          aria-pressed={autoPlay}
          title="Play the sound again after every change"
          onClick={() => setAutoPlay(!autoPlay)}
        >
          Auto-play
        </Button>
        <div className="flex-1" />
        <Button title="Make relatives of this sound (Ctrl+Enter)" onClick={() => void generate()}>
          <Shuffle size={14} /> Variations
        </Button>
        <Keep />
      </div>
      {variations.length > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          <fieldset aria-label="Variations" className="flex flex-wrap gap-1">
            {variations.map((variation, index) => (
              <div
                // biome-ignore lint/suspicious/noArrayIndexKey: the position is the variation
                key={index}
                className={`flex items-center rounded-lg pr-1 ${marked.includes(index) ? "bg-accent/15" : "bg-panel"}`}
              >
                <Mark useSelection={useSoundSelection} index={index} />
                <button
                  type="button"
                  aria-label={`Variation ${index + 1}`}
                  aria-pressed={index === selected}
                  title={`${variation.durationSecs.toFixed(2)} s${index === 0 ? ", the original" : ""}${saved[index] ? ", saved" : ""}`}
                  onClick={() => void select(index)}
                  className={NUMBERS}
                >
                  {pinned === index ? "A" : index + 1}
                </button>
              </div>
            ))}
          </fieldset>
          <SelectionActions useSelection={useSoundSelection} />
        </div>
      )}
      <GraphEditor />
      <CurvePanel />
    </div>
  );
}

function ModeSwitch() {
  const { mode, designing, setMode } = useSfx();
  return (
    <Segmented
      label="Sounds view mode"
      value={designing ? "design" : mode}
      options={[
        ["graph", "Graph"],
        ["quick", "Quick"],
        ["design", "Design"],
      ]}
      onChange={(next) => {
        if (next === "design") useSfx.setState({ designing: true });
        else void setMode(next);
      }}
    />
  );
}

export function SoundStudio() {
  const mode = useSfx((s) => s.mode);
  const designing = useSfx((s) => s.designing);
  const ready = useSfx((s) => s.presets.length > 0);
  useEffect(() => {
    if (ready) void useSfx.getState().opened();
  }, [ready]);
  if (designing)
    return (
      <div className="@container flex h-full min-h-fit flex-col gap-3 px-4 py-1">
        <Designer mode={<ModeSwitch />} />
      </div>
    );
  return mode === "graph" ? <GraphStudio /> : <QuickStudio />;
}

/** The position in frames, if the engine is playing this thing. */
export function usePlayhead(key: string) {
  return useTransport((s) =>
    s.loaded === key && s.state.status !== "stopped" ? Math.round(s.state.positionSecs * RATE) : null,
  );
}
