import { Dices, GitFork, Play, Save } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Range } from "../../design-system/Range.tsx";
import { Waveform } from "../../design-system/Waveform.tsx";
import { ipc } from "../../lib/ipc.ts";
import { enqueueWrite, projectSession, useStore } from "../../lib/store.ts";
import { Mark, SelectionActions } from "../export/Selection.tsx";
import { useSynthSelection } from "../export/variations.ts";
import { useLibrary } from "../library/store.ts";
import { Slider } from "../sfx/Slider.tsx";
import { usePlayhead } from "../sfx/SoundStudio.tsx";
import { newSeed, useSfx } from "../sfx/store.ts";
import { controls, type Design, designSound, starters, type Trait } from "./design.ts";
import { previewTarget, renderDesign, useFamily } from "./family.ts";

export function DesignerControls() {
  const {
    family: { current },
    edit,
  } = useFamily();
  const defaults = starters.find((d) => d.kind === current.kind) ?? starters[0];
  return (
    <div className="space-y-2 overflow-auto px-4 pb-4">
      <h3 className="font-semibold">{current.kind}</h3>
      {(Object.keys(controls) as Trait[]).map((key) => {
        const [name, min, max, step, unit] = controls[key];
        return (
          <Slider
            key={key}
            label={name}
            unit={unit.trim()}
            min={min}
            max={max}
            step={step}
            value={current[key]}
            defaultValue={defaults[key]}
            centred={key === "sweep"}
            onChange={(value) => edit({ current: { ...current, [key]: value } }, key)}
          />
        );
      })}
      <label className="flex items-center justify-between gap-2">
        Sound seed
        <input
          className="control w-32"
          inputMode="numeric"
          value={current.seed}
          onChange={(e) => edit({ current: { ...current, seed: seedOf(e.target.value) } }, "soundSeed")}
        />
      </label>
    </div>
  );
}

const seedOf = (text: string) => Math.min(4294967295, Number(text.replace(/\D/g, "")));
const description = (d: Design) => `${d.kind} · ${d.frequency} Hz · ${d.length} s`;

function Family() {
  const { family, edit, breed } = useFamily();
  const { marked, saving } = useSynthSelection();
  return (
    <section aria-label="Breed variations" className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        {(["a", "b"] as const).map((key) => {
          const letter = key.toUpperCase();
          const parent = family[key];
          return (
            <div key={key} className="flex flex-wrap items-center gap-2 rounded-2xl bg-panel p-2">
              <button
                type="button"
                className="flex flex-1 items-center gap-3 rounded-xl p-2 text-left hover:bg-elevated aria-pressed:text-accent"
                aria-label={`Select parent ${letter}`}
                aria-pressed={family.current === parent}
                onClick={() => edit({ current: parent })}
              >
                <strong>{letter}</strong> {description(parent)}
              </button>
              <Button disabled={family.current === parent} onClick={() => edit({ [key]: family.current })}>
                Set {letter}
              </Button>
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2">
          Mutation
          <Range
            aria-label="Mutation"
            min={0}
            max={30}
            value={family.mutation}
            onChange={(e) => edit({ mutation: Number(e.target.value) }, "mutation")}
          />
          <span className="w-10">{family.mutation}%</span>
        </label>
        <label className="flex items-center gap-2">
          Breed seed
          <input
            className="control w-28"
            inputMode="numeric"
            value={family.seed}
            onChange={(e) => edit({ seed: seedOf(e.target.value) }, "seed")}
          />
        </label>
        <Button className="ml-auto" title="Ctrl+Enter" disabled={saving} onClick={breed}>
          <GitFork size={14} /> Breed variations
        </Button>
      </div>
      {family.children.length ? (
        <>
          <div className="grid grid-cols-2 gap-2 @min-[44rem]:grid-cols-4">
            {family.children.map((child, i) => (
              <div
                key={child.seed}
                className={`relative rounded-xl ${marked.includes(i) ? "ring-1 ring-accent" : ""}`}
              >
                <div className="absolute top-1.5 right-1">
                  <Mark useSelection={useSynthSelection} index={i} />
                </div>
                <button
                  type="button"
                  aria-pressed={family.current === child}
                  onClick={() => edit({ current: child })}
                  className="w-full space-y-1 rounded-xl bg-panel p-3 text-left hover:bg-elevated aria-pressed:bg-accent/15 aria-pressed:text-accent"
                >
                  <span className="block pr-6 font-semibold">
                    Variation {i + 1} · {child.kind}
                  </span>
                  <span className="block">
                    {child.frequency} Hz · {child.length} s
                  </span>
                  <span className="block text-text-muted">
                    {child.rise} st · {child.air}% noise
                  </span>
                </button>
              </div>
            ))}
          </div>
          <SelectionActions useSelection={useSynthSelection} />
        </>
      ) : (
        <p className="text-text-muted">
          Set A and B from any two sounds, then breed four variations. Pick a variation and set it as a parent
          to keep evolving it.
        </p>
      )}
    </section>
  );
}

export function Designer({ mode }: { mode: React.ReactNode }) {
  const {
    family: { current, children },
    edit,
    preview,
    play,
    busy,
  } = useFamily();
  const project = useStore((s) => s.app?.project);
  const selection = useSynthSelection();
  const child = children.indexOf(current);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const playhead = usePlayhead(preview ? `variation:${preview.id}:0` : "");
  useEffect(() => {
    const timer = setTimeout(() => void renderDesign(current), 120);
    return () => clearTimeout(timer);
  }, [current]);
  const save = async () => {
    if (!preview) return;
    setSaving(true);
    await enqueueWrite("variations", async (session) => {
      const asset = await ipc.saveVariation(
        preview.id,
        0,
        name.trim() || `${current.kind} ${current.seed}`,
        undefined,
        session,
      );
      await useLibrary.getState().refresh();
      if (session !== projectSession()) return;
      if (child >= 0 && children === useFamily.getState().family.children) {
        useSynthSelection.setState((s) => ({ saved: { ...s.saved, [child]: asset.id } }));
      }
      useStore.setState({ notice: `Saved “${asset.name}” to the library` });
    });
    setSaving(false);
  };
  const info = preview?.variations[0];
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {mode}
        {starters.map((d) => (
          <Button
            key={d.kind}
            aria-pressed={current.kind === d.kind}
            title={`Start from the ${d.kind.toLowerCase()} preset`}
            onClick={() => edit({ current: d })}
          >
            {d.kind}
          </Button>
        ))}
        <Button variant="ghost" onClick={() => edit({ current: { ...current, seed: newSeed() } })}>
          <Dices size={15} /> New seed
        </Button>
        <Button className="ml-auto" onClick={() => void useSfx.getState().openSound(designSound(current))}>
          Send to graph editor
        </Button>
      </div>
      <div className="dots relative min-h-28 flex-1 overflow-hidden rounded-2xl">
        {preview ? (
          <Waveform
            label="Synth sound waveform"
            className="absolute inset-0 h-full w-full"
            playhead={playhead}
            target={previewTarget(preview)}
          />
        ) : (
          <div className="absolute inset-0 grid place-items-center text-text-muted">
            {busy ? "Rendering…" : <Button onClick={() => void renderDesign()}>Render preview</Button>}
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" disabled={!preview} onClick={() => void play()}>
          <Play size={14} /> Play sound
        </Button>
        <span role="status" className="text-text-muted">
          {info && `${current.kind} · ${current.length} s · Peak ${info.peakDb.toFixed(1)} dBFS`}
        </span>
        <input
          aria-label="Sound name"
          className="control ml-auto w-40"
          value={name}
          maxLength={120}
          placeholder={`${current.kind} ${current.seed}`}
          onChange={(e) => setName(e.target.value)}
        />
        <Button
          disabled={!project || saving || selection.saving || !preview}
          title={!project ? "Open a project to save" : undefined}
          onClick={() => void save()}
        >
          <Save size={14} /> Save to library
        </Button>
      </div>
      <Family />
    </>
  );
}
