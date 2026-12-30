import { Plus, Wand2 } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Dialog } from "../../design-system/Dialog.tsx";
import { Field, inputClass } from "../../design-system/Field.tsx";
import type { Mood } from "../../generated/Mood.ts";
import type { Scale } from "../../generated/Scale.ts";
import type { Song } from "../../generated/Song.ts";
import { guard, useStore } from "../../lib/store.ts";
import { useExport } from "../export/store.ts";
import { useLibrary } from "../library/store.ts";
import { usePlayhead } from "../sfx/SoundStudio.tsx";
import { newSeed } from "../sfx/store.ts";
import {
  addTrack,
  freeStart,
  MAX_TRACKS,
  newId,
  PITCH_NAMES,
  patternFrames,
  placeClip,
  SCALES,
  type Snap,
  setTempo,
  snapTo,
  songFrames,
} from "./edit.ts";
import { PatternEditor } from "./PatternEditor.tsx";
import { useMusic } from "./store.ts";
import { Timeline } from "./Timeline.tsx";

const selectClass = "h-7 rounded-md border border-control-border bg-bg px-2 text-text";
const MOODS: Mood[] = ["calm", "tense", "heroic", "mysterious", "upbeat", "melancholy"];
const title = (word: string) => word[0]?.toUpperCase() + word.slice(1);

function Tempo({
  value,
  onCommit,
  min = 40,
  max = 240,
}: {
  value: number;
  onCommit: (tempo: number) => void;
  min?: number;
  max?: number;
}) {
  return (
    <label className="flex items-center gap-1 text-text-muted">
      Tempo
      <input
        type="number"
        min={min}
        max={max}
        key={value}
        defaultValue={value}
        onBlur={(e) => {
          const tempo = Number(e.target.value);
          if (tempo >= min && tempo <= max) onCommit(tempo);
          else e.target.value = String(value);
        }}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        className={`h-7 w-16! font-mono ${inputClass}`}
      />
    </label>
  );
}

function KeyChoice({ song, change }: { song: Song; change: (changes: Partial<Song>) => void }) {
  return (
    <>
      <label className="flex items-center gap-1 text-text-muted">
        Key
        <select
          className={selectClass}
          value={song.key}
          onChange={(e) => change({ key: Number(e.target.value) })}
        >
          {PITCH_NAMES.map((name, i) => (
            <option key={name} value={i}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <select
        aria-label="Scale"
        className={selectClass}
        value={song.scale}
        onChange={(e) => change({ scale: e.target.value as Scale })}
      >
        {Object.entries(SCALES).map(([id, { name }]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
      <label className="flex items-center gap-1 text-text-muted">
        Time
        <select
          className={selectClass}
          value={song.beatsPerBar}
          onChange={(e) => change({ beatsPerBar: Number(e.target.value) })}
        >
          <option value={4}>4/4</option>
          <option value={3}>3/4</option>
        </select>
      </label>
    </>
  );
}

function ComposeDialog({ song, onClose }: { song: Song; onClose: () => void }) {
  const compose = useMusic((s) => s.compose);
  const [settings, setSettings] = useState({ ...song, tempo: Math.min(180, Math.max(60, song.tempo)) });
  const [mood, setMood] = useState<Mood>("heroic");
  const [bars, setBars] = useState(8);
  const [seed, setSeed] = useState(newSeed);
  const [busy, setBusy] = useState(false);
  const error = useStore((s) => s.error);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    const { key, scale, beatsPerBar, tempo } = settings;
    const base = (s: Song) => ({ ...setTempo(s, tempo), key, scale, beatsPerBar });
    if (await compose({ mood, bars, seed }, base)) onClose();
    setBusy(false);
  };
  return (
    <Dialog title="Generate loop" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)} className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-1 text-text-muted">
            Mood
            <select className={selectClass} value={mood} onChange={(e) => setMood(e.target.value as Mood)}>
              {MOODS.map((m) => (
                <option key={m} value={m}>
                  {title(m)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1 text-text-muted">
            Length
            <select className={selectClass} value={bars} onChange={(e) => setBars(Number(e.target.value))}>
              {[2, 4, 8, 12, 16].map((n) => (
                <option key={n} value={n}>
                  {n} bars
                </option>
              ))}
            </select>
          </label>
          <Tempo
            min={60}
            max={180}
            value={settings.tempo}
            onCommit={(tempo) => setSettings({ ...settings, tempo })}
          />
          <KeyChoice song={settings} change={(c) => setSettings({ ...settings, ...c })} />
        </div>
        <Field
          label="Seed (the same seed and settings give the same loop)"
          inputMode="numeric"
          value={seed}
          onChange={(e) => setSeed(Math.min(4_294_967_295, Number(e.target.value.replace(/\D/g, ""))))}
        />
        <p className="text-text-muted">
          Adds drums, bass, harmony and melody after what is already there, as patterns you can edit.
        </p>
        {error && (
          <p role="alert" className="text-danger" title={error.detail ?? undefined}>
            {error.message}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? "Writing…" : "Generate"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Master level and a peak meter that reads the mix at the playhead. */
function Master({ song }: { song: Song }) {
  const { info, edit } = useMusic();
  const playhead = usePlayhead("song");
  const level = playhead === null ? 0 : (info?.levels[Math.floor(playhead / 2400)] ?? 0);
  // -48 dB to 0 dB across the bar.
  const shown = level > 0 ? Math.max(0, Math.min(1, 1 + (20 * Math.log10(level)) / 48)) : 0;
  const clipping = info !== null && info.peakDb > 0;
  return (
    <div className="ml-auto flex items-center gap-2">
      <label className="flex items-center gap-1 text-text-muted">
        Master
        <input
          type="range"
          aria-label="Master volume"
          min={-60}
          max={6}
          step={0.5}
          value={song.masterDb}
          onChange={(e) => void edit((s) => ({ ...s, masterDb: Number(e.target.value) }), "master")}
          onDoubleClick={() => void edit((s) => ({ ...s, masterDb: 0 }))}
          className="w-24 accent-accent-music"
        />
        <span className="w-10 text-right font-mono">{song.masterDb.toFixed(1)}</span>
      </label>
      {/* biome-ignore lint/a11y/useSemanticElements: a native meter cannot be styled to match */}
      <div
        role="meter"
        aria-label="Peak level"
        aria-valuemin={0}
        aria-valuemax={1}
        aria-valuenow={shown}
        tabIndex={-1}
        className="h-2.5 w-40 overflow-hidden rounded-sm border border-control-border bg-bg"
      >
        <div
          className={`h-full ${shown >= 1 ? "bg-danger" : "bg-accent-music"}`}
          style={{ width: `${shown * 100}%` }}
        />
      </div>
      <span
        role="status"
        className={`w-24 font-mono ${clipping ? "text-danger" : "text-text-muted"}`}
        title="Highest sample of the whole mix"
      >
        {info && info.frames > 0 ? `${clipping ? "Clips " : "Peak "}${info.peakDb.toFixed(1)}` : ""}
      </span>
    </div>
  );
}

/** Put a pattern or a library sound on the selected track at the playhead. */
function AddClip({ song }: { song: Song }) {
  const { trackId, cursor, snap, edit, set } = useMusic();
  const assets = useLibrary((s) => s.library.assets).filter((a) => !a.missing);
  const track = song.tracks.find((t) => t.id === trackId) ?? song.tracks[0];
  const place = (value: string) => {
    if (!track) return;
    const [kind, id = ""] = value.split(/:(.*)/);
    const pattern = song.patterns.find((p) => p.id === id);
    const asset = assets.find((a) => a.id === id);
    const length = kind === "pattern" && pattern ? patternFrames(pattern, song) : asset ? asset.frames : 0;
    if (!length) return;
    const clip = {
      id: newId(),
      source: kind === "pattern" ? ({ kind: "pattern", id } as const) : ({ kind: "asset", id } as const),
      start: freeStart(track, snapTo(song, snap, cursor), length),
      sourceIn: 0,
      length,
      gainDb: 0,
      fadeIn: 0,
      fadeOut: 0,
    };
    set({ clipId: clip.id, trackId: track.id });
    void edit((s) => placeClip(s, track.id, clip));
  };
  return (
    <select
      aria-label="Add clip"
      className={selectClass}
      value=""
      disabled={!track || (song.patterns.length === 0 && assets.length === 0)}
      title={track ? `Adds to ${track.name} at the playhead` : "Add a track first"}
      onChange={(e) => place(e.target.value)}
    >
      <option value="">Add clip…</option>
      {song.patterns.length > 0 && (
        <optgroup label="Patterns">
          {song.patterns.map((p) => (
            <option key={p.id} value={`pattern:${p.id}`}>
              {p.name}
            </option>
          ))}
        </optgroup>
      )}
      {assets.length > 0 && (
        <optgroup label="Library">
          {assets.map((a) => (
            <option key={a.id} value={`asset:${a.id}`}>
              {a.name}
            </option>
          ))}
        </optgroup>
      )}
    </select>
  );
}

export function MusicStudio() {
  const project = useStore((s) => s.app?.project);
  const { song, view, snap, zoom, set, load, edit } = useMusic();
  const [composing, setComposing] = useState(false);
  useEffect(() => {
    if (project?.id) void load();
  }, [project?.id, load]);
  if (!project) return <p className="p-6 text-text-muted">Open a project to make music.</p>;
  if (!song) return <p className="p-6 text-text-muted">Loading the arrangement…</p>;
  const change = (changes: Partial<Song>) => void edit((s) => ({ ...s, ...changes }));
  const exportMix = (what: "song" | "region") => {
    void guard(async () => {
      await useMusic.getState().saved();
      useExport.getState().open([what], { ...useExport.getState().settings, channels: 2 });
    });
  };
  const empty = songFrames(song) === 0;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-1.5">
        {(["arrange", "patterns"] as const).map((v) => (
          <Button
            key={v}
            aria-pressed={view === v}
            className={view === v ? "border-accent-music" : ""}
            onClick={() => set({ view: v })}
          >
            {title(v)}
          </Button>
        ))}
        <Tempo value={song.tempo} onCommit={(tempo) => void edit((s) => setTempo(s, tempo))} />
        <KeyChoice song={song} change={change} />
        <Button onClick={() => setComposing(true)}>
          <Wand2 size={14} /> Generate loop
        </Button>
      </div>
      {view === "arrange" ? (
        <>
          <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-1.5">
            <Button disabled={song.tracks.length >= MAX_TRACKS} onClick={() => void edit((s) => addTrack(s))}>
              <Plus size={14} /> Add track
            </Button>
            <AddClip song={song} />
            <label className="flex items-center gap-1 text-text-muted">
              Snap
              <select
                className={selectClass}
                value={snap}
                onChange={(e) => set({ snap: e.target.value as Snap })}
              >
                <option value="bar">Bar</option>
                <option value="beat">Beat</option>
                <option value="step">Step</option>
                <option value="off">Off</option>
              </select>
            </label>
            <label className="flex items-center gap-1 text-text-muted">
              Zoom
              <input
                type="range"
                min={10}
                max={200}
                value={zoom}
                onChange={(e) => set({ zoom: Number(e.target.value) })}
                className="w-20 accent-accent-music"
              />
            </label>
            {song.loopRegion && (
              <Button onClick={() => change({ loopRegion: null })}>Clear loop region</Button>
            )}
            <Button disabled={empty} onClick={() => exportMix("song")}>
              Export mix
            </Button>
            <Button disabled={empty || !song.loopRegion} onClick={() => exportMix("region")}>
              Export loop
            </Button>
          </div>
          {song.tracks.length === 0 ? (
            <p className="m-auto p-6 text-center text-text-muted">
              Nothing here yet. Generate a loop, or add a track and put patterns or library sounds on it.
            </p>
          ) : (
            <Timeline song={song} />
          )}
          <div className="flex shrink-0 items-center border-t border-border bg-panel px-3 py-1">
            <Master song={song} />
          </div>
        </>
      ) : (
        <PatternEditor song={song} />
      )}
      {composing && <ComposeDialog song={song} onClose={() => setComposing(false)} />}
    </div>
  );
}
