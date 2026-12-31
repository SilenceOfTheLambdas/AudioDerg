// What is on the canvas, whether the library has it, and the ways in and out.
import { Save } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { useStore } from "../../lib/store.ts";
import { useLibrary } from "../library/store.ts";
import { CATEGORIES } from "./categories.ts";
import { linkedAsset, soundState, suggestedName, useSfx } from "./store.ts";

const STATES = {
  new: ["New, not in library", "text-warning"],
  changed: ["Changed", "text-warning"],
  saved: ["Saved", "text-text-muted"],
} as const;

export function SoundHeader() {
  const { presets, sound, saving, save, startFrom, openAsset } = useSfx();
  const assets = useLibrary((s) => s.library.assets);
  const project = useStore((s) => s.app?.project);
  const asset = useSfx(linkedAsset);
  const state = useSfx(soundState);
  const suggested = useSfx(suggestedName);
  const [name, setName] = useState("");
  // A different sound on the canvas brings its own name.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `doc` says that it is a different one
  useEffect(() => setName(asset?.name ?? ""), [asset?.name, sound?.doc]);
  if (!sound) return null;
  const openable = assets.filter((a) => a.request && !a.missing);
  const rename = () => {
    const typed = name.trim();
    if (!asset || typed === asset.name) return;
    if (typed) void useLibrary.getState().update(asset.id, { name: typed });
    else setName(asset.name);
  };
  const [label, colour] = STATES[state];

  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        aria-label="Sound name"
        className="control w-52 font-semibold"
        value={name}
        placeholder={suggested}
        onChange={(e) => setName(e.target.value)}
        onBlur={rename}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      />
      <span role="status" aria-label="Sound state" className={`whitespace-nowrap ${colour}`}>
        {label}
      </span>
      <div className="flex-1" />
      <select
        aria-label="New sound"
        title="Start a new sound. Undo brings this one back."
        className="control w-24"
        value=""
        onChange={(e) => {
          const chosen = e.target.value;
          if (chosen === "design") useSfx.setState({ designing: true });
          else void startFrom(chosen === "blank" ? "" : chosen);
        }}
      >
        <option disabled value="">
          New…
        </option>
        <option value="blank">Blank</option>
        <option value="design">Riser, sweep or drone</option>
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
      <select
        aria-label="Open sound"
        title="Open a sound from the library"
        className="control w-28"
        disabled={openable.length === 0}
        value=""
        onChange={(e) => {
          const chosen = openable.find((a) => a.id === e.target.value);
          if (chosen) void openAsset(chosen);
        }}
      >
        <option disabled value="">
          Open…
        </option>
        {openable.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>
      <Button
        variant="primary"
        disabled={!project || saving || state === "saved"}
        title={
          !project
            ? "Open a project to save sounds"
            : state === "changed"
              ? "Update this sound everywhere it is used. The old version is kept."
              : "Keep this sound in the library"
        }
        onClick={() => void save(false, name)}
      >
        <Save size={14} /> Save
      </Button>
      <Button
        disabled={!project || saving || !asset}
        title="Keep this as another sound and leave the saved one as it is"
        onClick={() => void save(true, name)}
      >
        Save as new
      </Button>
    </div>
  );
}
