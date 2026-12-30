import { Dices, Music, Play, Save, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Range } from "../../design-system/Range.tsx";
import { Segmented } from "../../design-system/Segmented.tsx";
import type { ChordKind } from "../../generated/ChordKind.ts";
import type { Mood } from "../../generated/Mood.ts";
import type { Role } from "../../generated/Role.ts";
import type { Scene } from "../../generated/Scene.ts";
import { useStore } from "../../lib/store.ts";
import { PITCH_NAMES, SCALES } from "../music/edit.ts";
import { newSeed } from "../sfx/store.ts";
import { chordName, KINDS } from "./chords.ts";
import { Designer } from "./Designer.tsx";
import { useFamily } from "./family.ts";
import { framesPerBar, Journey } from "./Journey.tsx";
import { SoundPad } from "./SoundPad.tsx";
import { useSynth } from "./store.ts";

const MOODS: Mood[] = ["calm", "tense", "heroic", "mysterious", "upbeat", "melancholy"];
const LENGTHS: [number, string][] = [
  [30, "30 seconds"],
  [60, "1 minute"],
  [120, "2 minutes"],
  [240, "4 minutes"],
];
export const ROLE_NAMES: Record<Role, string> = {
  drone: "Drone",
  chords: "Chords",
  pulse: "Pulse",
  arp: "Arp",
  sparkle: "Sparkle",
};
const title = (word: string) => word[0]?.toUpperCase() + word.slice(1);
const clock = (secs: number) => `${Math.floor(secs / 60)}:${String(Math.round(secs % 60)).padStart(2, "0")}`;

function Mode() {
  const designing = useFamily((s) => s.designing);
  return (
    <Segmented
      label="Synth mode"
      value={designing ? "design" : "scene"}
      options={[
        ["scene", "Soundscape"],
        ["design", "Sound design"],
      ]}
      onChange={(mode) => useFamily.setState({ designing: mode === "design" })}
    />
  );
}

/** What the next soundscape is made from, and the button that makes it. */
function NewScene() {
  const { recipe, set, create, scene } = useSynth();
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
      <Mode />
      <label className="flex items-center gap-1 text-text-muted">
        Mood
        <select
          className="control"
          value={recipe.mood}
          onChange={(e) => set({ recipe: { mood: e.target.value as Mood } })}
        >
          {MOODS.map((m) => (
            <option key={m} value={m}>
              {title(m)}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-1 text-text-muted">
        Key
        <select
          className="control"
          value={recipe.key}
          onChange={(e) => set({ recipe: { key: Number(e.target.value) } })}
        >
          {PITCH_NAMES.map((name, i) => (
            <option key={name} value={i}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-1 text-text-muted">
        Length
        <select
          className="control"
          value={recipe.secs}
          onChange={(e) => set({ recipe: { secs: Number(e.target.value) } })}
        >
          {LENGTHS.map(([secs, text]) => (
            <option key={secs} value={secs}>
              {text}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-1 text-text-muted">
        Seed
        <input
          inputMode="numeric"
          className="control w-28"
          value={recipe.seed}
          title="The same seed and settings give the same soundscape"
          onChange={(e) =>
            set({ recipe: { seed: Math.min(4_294_967_295, Number(e.target.value.replace(/\D/g, ""))) } })
          }
        />
      </label>
      <Button
        variant={scene ? "default" : "primary"}
        disabled={busy}
        title="Ctrl+Enter"
        onClick={() => {
          setBusy(true);
          void create().finally(() => setBusy(false));
        }}
      >
        <Sparkles size={14} /> New soundscape
      </Button>
    </div>
  );
}

function Layers({ scene }: { scene: Scene }) {
  const { role, set, layer } = useSynth();
  return (
    <ul aria-label="Layers" className="space-y-1">
      {scene.layers.map((l) => {
        const name = ROLE_NAMES[l.role];
        return (
          <li
            key={l.role}
            data-picked={l.role === role || undefined}
            className="flex items-center gap-3 rounded-full bg-panel py-1 pr-3 pl-1 data-picked:bg-elevated"
          >
            <Button
              aria-pressed={l.on}
              aria-label={`${name} on`}
              className="w-12"
              onClick={() => void layer(l.role, { on: !l.on })}
            >
              {l.on ? "On" : "Off"}
            </Button>
            <button
              type="button"
              aria-pressed={l.role === role}
              className="w-20 text-left font-semibold"
              onClick={() => set({ role: l.role })}
            >
              {name}
            </button>
            <Range
              aria-label={`${name} level`}
              min={0}
              max={100}
              value={Math.round(l.level * 100)}
              disabled={!l.on}
              onChange={(e) => void layer(l.role, { level: Number(e.target.value) / 100 }, `level-${l.role}`)}
              className="min-w-0 flex-1"
            />
            {/* Only these two are drawn from the seed. */}
            {l.role === "arp" || l.role === "sparkle" ? (
              <Button
                variant="ghost"
                aria-label={`New ${name.toLowerCase()} notes`}
                title="New notes"
                onClick={() => void layer(l.role, { seed: newSeed() })}
              >
                <Dices size={14} />
              </Button>
            ) : (
              <span className="w-8" />
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Chords({ scene }: { scene: Scene }) {
  const { edit, newChords } = useSynth();
  const [picked, setPicked] = useState(0);
  const chord = scene.chords[picked];
  const change = (changes: Partial<NonNullable<typeof chord>>) =>
    void edit((s) => ({
      ...s,
      chords: s.chords.map((c, i) => (i === picked ? { ...c, ...changes } : c)),
    }));
  return (
    <section aria-label="Chords" className="flex flex-wrap items-center gap-2">
      {scene.chords.map((c, i) => (
        <Button
          // biome-ignore lint/suspicious/noArrayIndexKey: a chord is its place in the round
          key={i}
          aria-pressed={i === picked}
          className="min-w-14"
          onClick={() => setPicked(i)}
        >
          {chordName(scene.key, scene.scale, c)}
        </Button>
      ))}
      {chord && (
        <>
          <select
            aria-label="Chord step"
            className="control"
            value={chord.degree}
            onChange={(e) => change({ degree: Number(e.target.value) })}
          >
            {[0, 1, 2, 3, 4, 5, 6].map((degree) => (
              <option key={degree} value={degree}>
                {degree + 1}: {chordName(scene.key, scene.scale, { degree, kind: chord.kind })}
              </option>
            ))}
          </select>
          <select
            aria-label="Chord kind"
            className="control"
            value={chord.kind}
            onChange={(e) => change({ kind: e.target.value as ChordKind })}
          >
            {KINDS.map(([kind, text]) => (
              <option key={kind} value={kind}>
                {text}
              </option>
            ))}
          </select>
        </>
      )}
      <Button onClick={() => void newChords()}>
        <Dices size={14} /> New chords
      </Button>
      <label className="flex items-center gap-1 text-text-muted">
        Each lasts
        <select
          className="control"
          value={scene.chordBars}
          onChange={(e) => void edit((s) => ({ ...s, chordBars: Number(e.target.value) }))}
        >
          <option value={1}>1 bar</option>
          <option value={2}>2 bars</option>
          <option value={4}>4 bars</option>
        </select>
      </label>
    </section>
  );
}

function Settings({ scene }: { scene: Scene }) {
  const edit = useSynth((s) => s.edit);
  const secs = (scene.bars * framesPerBar(scene)) / 48_000;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-text-muted">
      <span>
        {PITCH_NAMES[scene.key]} {SCALES[scene.scale].name.toLowerCase()} · {scene.bars} bars · {clock(secs)}
      </span>
      <label className="flex items-center gap-1">
        Tempo
        <input
          type="number"
          min={40}
          max={180}
          key={scene.tempo}
          defaultValue={scene.tempo}
          className="control w-16"
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          onBlur={(e) => {
            const tempo = Number(e.target.value);
            if (tempo >= 40 && tempo <= 180) void edit((s) => (s.tempo === tempo ? s : { ...s, tempo }));
            else e.target.value = String(scene.tempo);
          }}
        />
      </label>
      <label className="flex items-center gap-2">
        Reverb
        <Range
          aria-label="Reverb"
          min={0}
          max={100}
          value={Math.round(scene.space * 100)}
          onChange={(e) => void edit((s) => ({ ...s, space: Number(e.target.value) / 100 }), "space")}
          className="w-28"
        />
      </label>
      <label className="flex items-center gap-1">
        <input
          type="checkbox"
          checked={scene.looped}
          onChange={(e) => void edit((s) => ({ ...s, looped: e.target.checked }))}
        />
        Loops cleanly
      </label>
    </div>
  );
}

/** Where the soundscape goes when it is ready. */
function Keep({ scene }: { scene: Scene }) {
  const { play, toMusic, keep, info, rendering } = useSynth();
  const project = useStore((s) => s.app?.project);
  const [name, setName] = useState("");
  const suggested = `${title(scene.mood)} soundscape`;
  const [saving, setSaving] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="primary" onClick={() => void play()}>
        <Play size={14} /> Play soundscape
      </Button>
      <span role="status" className="min-w-28 text-text-muted">
        {rendering ? "Rendering…" : info ? `Peak ${info.peakDb.toFixed(1)} dBFS` : ""}
      </span>
      <div className="ml-auto flex flex-wrap items-center gap-2">
        {!project && <span className="text-text-muted">Open a project to keep it.</span>}
        <Button
          disabled={!project}
          title="Adds each layer as a track of patterns you can edit"
          onClick={() => void toMusic()}
        >
          <Music size={14} /> Send to Music
        </Button>
        <input
          aria-label="Name in the library"
          className="control w-44"
          maxLength={120}
          placeholder={suggested}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Button
          disabled={!project || saving}
          title="Saves it as it sounds now, ready to export"
          onClick={() => {
            setSaving(true);
            void keep(name.trim() || suggested).finally(() => setSaving(false));
          }}
        >
          <Save size={14} /> Save to library
        </Button>
      </div>
    </div>
  );
}

export function SynthStudio() {
  const { scene, role, load, layer } = useSynth();
  const project = useStore((s) => s.app?.projectSession);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another project has another scene
  useEffect(() => void load(), [project, load]);
  const designing = useFamily((s) => s.designing);
  if (designing)
    return (
      <div className="@container flex h-full min-h-fit flex-col gap-3 px-4 py-1">
        <Designer mode={<Mode />} />
      </div>
    );
  const picked = scene?.layers.find((l) => l.role === role);
  return (
    <div className="flex h-full min-h-fit flex-col gap-3 px-4 py-1">
      <NewScene />
      {scene ? (
        <>
          <div className="grid grid-cols-[minmax(11rem,15rem)_minmax(0,1fr)] gap-4">
            {picked ? (
              <SoundPad layer={picked} onChange={(at) => void layer(picked.role, at, `pad-${picked.role}`)} />
            ) : (
              <span />
            )}
            <div className="flex min-w-0 flex-col justify-between gap-2">
              <Layers scene={scene} />
              <Settings scene={scene} />
            </div>
          </div>
          <Chords scene={scene} />
          <Journey scene={scene} />
          <Keep scene={scene} />
        </>
      ) : (
        <p className="m-auto max-w-md text-center text-text-muted">
          Pick a mood, key and length, then make a soundscape: a drone, slow chords, a soft arpeggio and a
          little sparkle, all yours to reshape.
        </p>
      )}
    </div>
  );
}
