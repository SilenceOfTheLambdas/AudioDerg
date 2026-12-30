import { Copy, Plus, Repeat, Square, Trash2 } from "lucide-react";
import { type KeyboardEvent, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { inputClass } from "../../design-system/Field.tsx";
import type { DrumVoice } from "../../generated/DrumVoice.ts";
import type { Instrument } from "../../generated/Instrument.ts";
import type { Note } from "../../generated/Note.ts";
import type { Part } from "../../generated/Part.ts";
import type { Pattern } from "../../generated/Pattern.ts";
import type { Song } from "../../generated/Song.ts";
import { guard } from "../../lib/store.ts";
import { useTransport } from "../../lib/transport.ts";
import { useExport } from "../export/store.ts";
import { useLibrary } from "../library/store.ts";
import { usePlayhead } from "../sfx/SoundStudio.tsx";
import {
  changePart,
  changePattern,
  framesPerStep,
  newId,
  noteName,
  patternSteps,
  removePattern,
  scalePitches,
  toggleNote,
} from "./edit.ts";
import { useMusic } from "./store.ts";

export const DRUMS: [DrumVoice, string][] = [
  ["kick", "Kick"],
  ["snare", "Snare"],
  ["closedHat", "Closed hat"],
  ["openHat", "Open hat"],
  ["lowTom", "Low tom"],
  ["highTom", "High tom"],
  ["clap", "Clap"],
  ["cymbal", "Cymbal"],
];

const selectClass = "h-7 rounded-md border border-control-border bg-bg px-2 text-text";

/** Arrows move between cells; only one cell is in the tab order. */
function useGrid(rows: number, columns: number) {
  const [at, setAt] = useState<[number, number]>([0, 0]);
  const row = Math.min(at[0], rows - 1);
  const column = Math.min(at[1], columns - 1);
  return {
    cell: (r: number, c: number) => ({
      "data-cell": `${r}:${c}`,
      tabIndex: r === row && c === column ? 0 : -1,
      onFocus: () => setAt([r, c]),
    }),
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      const move = {
        ArrowUp: [-1, 0],
        ArrowDown: [1, 0],
        ArrowLeft: [0, -1],
        ArrowRight: [0, 1],
      }[event.key];
      if (!move) return;
      event.preventDefault();
      const next = `${Math.max(0, Math.min(rows - 1, row + (move[0] ?? 0)))}:${Math.max(0, Math.min(columns - 1, column + (move[1] ?? 0)))}`;
      event.currentTarget.querySelector<HTMLElement>(`[data-cell="${next}"]`)?.focus();
    },
  };
}

function cellClass(step: number, note: Note | undefined, held: boolean, playing: boolean) {
  const beat = step % 4 === 0 ? "border-l-text-muted" : "border-l-border";
  const fill = note
    ? "bg-accent-music"
    : held
      ? "bg-accent-music/40"
      : step % 8 < 4
        ? "bg-elevated"
        : "bg-panel";
  // The column being heard.
  const now = playing ? "brightness-150 outline outline-1 -outline-offset-2 outline-text" : "";
  return `h-6 w-6 shrink-0 border border-border ${beat} ${fill} ${now}`;
}

type GridProps = {
  song: Song;
  pattern: Pattern;
  playing: number | null;
  velocity: number;
};

function StepRows({ song, pattern, playing, velocity, rows }: GridProps & { rows: [Part, number][] }) {
  const { edit, set, part: chosen } = useMusic();
  const steps = patternSteps(pattern, song.beatsPerBar);
  const grid = useGrid(rows.length, steps);
  return (
    // biome-ignore lint/a11y/useSemanticElements: a grid of toggle buttons, not a data table
    <div role="group" aria-label="Drum steps" onKeyDown={grid.onKeyDown} className="w-max">
      {rows.map(([part, index], r) => (
        <div key={index} className="flex items-center">
          <button
            type="button"
            aria-pressed={chosen === index}
            className={`sticky left-0 h-6 w-28 shrink-0 truncate pr-2 text-left ${chosen === index ? "bg-elevated" : "bg-bg"}`}
            onClick={() => set({ part: index })}
          >
            {part.name}
          </button>
          {Array.from({ length: steps }, (_, step) => step).map((step) => {
            const note = part.notes.find((n) => n.step === step);
            return (
              <button
                key={step}
                type="button"
                aria-label={`${part.name} step ${step + 1}`}
                aria-pressed={note !== undefined}
                className={cellClass(step, note, false, playing === step)}
                style={note && { opacity: 0.35 + 0.65 * note.velocity }}
                {...grid.cell(r, step)}
                onClick={() => {
                  set({ part: index });
                  const notes = toggleNote(part.notes, { step, length: 1, pitch: 60, velocity }, false);
                  void edit((s) => changePart(s, pattern.id, index, { notes }));
                }}
              />
            );
          })}
        </div>
      ))}
    </div>
  );
}

function NoteGrid({
  song,
  pattern,
  playing,
  velocity,
  part,
  index,
  length,
  octave,
}: GridProps & { part: Part; index: number; length: number; octave: number }) {
  const { edit, set } = useMusic();
  const steps = patternSteps(pattern, song.beatsPerBar);
  // Notes outside the scale, say after a change of key, still get a row.
  const scale = scalePitches(song.key, song.scale, octave);
  const low = scale[0] as number;
  const high = scale.at(-1) as number;
  const others = part.notes.map((n) => n.pitch).filter((p) => p >= low && p <= high && !scale.includes(p));
  const pitches = [...new Set([...scale, ...others])].sort((a, b) => b - a);
  const grid = useGrid(pitches.length, steps);
  const hidden = part.notes.filter((n) => n.pitch < low || n.pitch > high).length;
  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: a grid of toggle buttons, not a data table */}
      <div role="group" aria-label={`${part.name} notes`} onKeyDown={grid.onKeyDown} className="w-max">
        {pitches.map((pitch, r) => (
          <div key={pitch} className="flex items-center">
            <span
              className={`sticky left-0 w-28 shrink-0 bg-bg pr-2 text-right font-mono ${pitch % 12 === song.key ? "text-text" : "text-text-muted"}`}
            >
              {noteName(pitch)}
            </span>
            {Array.from({ length: steps }, (_, step) => step).map((step) => {
              const note = part.notes.find((n) => n.pitch === pitch && n.step === step);
              const held = part.notes.some(
                (n) => n.pitch === pitch && n.step < step && step < n.step + n.length,
              );
              return (
                <button
                  key={step}
                  type="button"
                  aria-label={`${noteName(pitch)} step ${step + 1}`}
                  aria-pressed={note !== undefined}
                  className={cellClass(step, note, held, playing === step)}
                  {...grid.cell(r, step)}
                  onClick={() => {
                    set({ part: index });
                    const notes = toggleNote(part.notes, { step, length, pitch, velocity }, true);
                    void edit((s) => changePart(s, pattern.id, index, { notes }));
                  }}
                />
              );
            })}
          </div>
        ))}
      </div>
      {hidden > 0 && (
        <p className="text-text-muted">{hidden} notes are above or below this range. Change the octave.</p>
      )}
    </>
  );
}

function AddPart({ pattern }: { pattern: Pattern }) {
  const { presets, edit, set } = useMusic();
  const assets = useLibrary((s) => s.library.assets).filter((a) => !a.missing);
  const add = (name: string, instrument: Instrument) => {
    set({ part: pattern.parts.length });
    void edit((s) =>
      changePattern(s, pattern.id, (p) => ({ ...p, parts: [...p.parts, { name, instrument, notes: [] }] })),
    );
  };
  return (
    <select
      aria-label="Add instrument"
      className={selectClass}
      value=""
      onChange={(e) => {
        const [kind, id = ""] = e.target.value.split(/:(.*)/);
        const preset = presets.find((p) => p.name === id);
        const drum = DRUMS.find(([voice]) => voice === id);
        const asset = assets.find((a) => a.id === id);
        if (kind === "synth" && preset) add(preset.name, { type: "synth", patch: preset.patch });
        if (kind === "drum" && drum) add(drum[1], { type: "drum", voice: drum[0] });
        if (kind === "pad" && asset) add(asset.name, { type: "sample", assetId: asset.id });
      }}
    >
      <option value="">Add instrument…</option>
      <optgroup label="Synth">
        {presets.map((p) => (
          <option key={p.name} value={`synth:${p.name}`}>
            {p.name}
          </option>
        ))}
      </optgroup>
      <optgroup label="Drums">
        {DRUMS.map(([voice, name]) => (
          <option key={voice} value={`drum:${voice}`}>
            {name}
          </option>
        ))}
      </optgroup>
      {assets.length > 0 && (
        <optgroup label="Library sound on a pad">
          {assets.map((a) => (
            <option key={a.id} value={`pad:${a.id}`}>
              {a.name}
            </option>
          ))}
        </optgroup>
      )}
    </select>
  );
}

export function PatternEditor({ song }: { song: Song }) {
  const { patternId, part: chosen, set, edit, addPattern } = useMusic();
  const [velocity, setVelocity] = useState(0.8);
  const [length, setLength] = useState(2);
  const [octave, setOctave] = useState<number | null>(null);
  const pattern = song.patterns.find((p) => p.id === patternId);
  const position = usePlayhead(`pattern:${patternId}`);
  const looping = useTransport(
    (s) => s.state.status === "playing" && (s.loaded?.startsWith("pattern:") ?? false),
  );
  const playing = position === null ? null : Math.floor(position / framesPerStep(song.tempo));
  const index = pattern ? Math.min(chosen, pattern.parts.length - 1) : -1;
  const part = pattern?.parts[index];
  // Choosing a drum leaves the note grid on the synth last worked on.
  const [lastSynth, setLastSynth] = useState(0);
  const isSynth = (p: Part | undefined) => p?.instrument.type === "synth";
  const synthIndex = isSynth(part)
    ? index
    : isSynth(pattern?.parts[lastSynth])
      ? lastSynth
      : (pattern?.parts.findIndex(isSynth) ?? -1);
  const synth = pattern?.parts[synthIndex] ?? null;
  if (synth && synthIndex !== lastSynth) setLastSynth(synthIndex);
  // Open a synth part around its own notes.
  const lowest = synth?.notes.length ? Math.min(...synth.notes.map((n) => n.pitch)) : 60;
  const shownOctave = octave ?? Math.max(1, Math.min(6, Math.floor((lowest - song.key) / 12) - 1));
  const change = (changes: Partial<Pattern>, tag?: string) =>
    pattern && void edit((s) => changePattern(s, pattern.id, (p) => ({ ...p, ...changes })), tag);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-1.5">
        <Button
          variant="primary"
          className="border-accent-music! bg-accent-music!"
          disabled={!pattern}
          aria-pressed={looping}
          title="Repeats the pattern while you edit it (Space)"
          onClick={() => void (looping ? useTransport.getState().stop() : useMusic.getState().play())}
        >
          {looping ? <Square size={14} /> : <Repeat size={14} />}
          {looping ? "Stop" : "Loop pattern"}
        </Button>
        <select
          aria-label="Pattern"
          className={selectClass}
          value={pattern?.id ?? ""}
          disabled={song.patterns.length === 0}
          onChange={(e) => {
            set({ patternId: e.target.value, part: 0 });
            setOctave(null);
          }}
        >
          {song.patterns.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <Button onClick={() => void addPattern()}>
          <Plus size={14} /> New pattern
        </Button>
        {pattern && (
          <>
            <input
              aria-label="Pattern name"
              key={pattern.id + pattern.name}
              defaultValue={pattern.name}
              onBlur={(e) => {
                const name = e.target.value.trim();
                if (name && name !== pattern.name) change({ name });
              }}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              className={`h-7 w-28! ${inputClass}`}
            />
            <Button
              variant="ghost"
              aria-label="Duplicate pattern"
              title="Duplicate pattern"
              onClick={() => {
                const copy = { ...pattern, id: newId(), name: `${pattern.name} copy` };
                set({ patternId: copy.id });
                void edit((s) => ({ ...s, patterns: [...s.patterns, copy] }));
              }}
            >
              <Copy size={14} />
            </Button>
            <Button
              variant="ghost"
              aria-label="Delete pattern"
              title="Delete pattern and its clips (Ctrl+Z undoes)"
              onClick={() => {
                set({ patternId: song.patterns.find((p) => p.id !== pattern.id)?.id ?? null, part: 0 });
                void edit((s) => removePattern(s, pattern.id));
              }}
            >
              <Trash2 size={14} />
            </Button>
            <label className="flex items-center gap-1 text-text-muted">
              Bars
              <select
                className={selectClass}
                value={pattern.bars}
                onChange={(e) => change({ bars: Number(e.target.value) })}
              >
                {[1, 2, 3, 4].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1 text-text-muted">
              Swing
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(pattern.swing * 100)}
                onChange={(e) => change({ swing: Number(e.target.value) / 100 }, "swing")}
                className="w-20 accent-accent-music"
              />
            </label>
            <label className="flex items-center gap-1 text-text-muted">
              Volume
              <select
                className={selectClass}
                value={velocity}
                onChange={(e) => setVelocity(Number(e.target.value))}
              >
                <option value={1}>Accent</option>
                <option value={0.8}>Normal</option>
                <option value={0.5}>Soft</option>
                <option value={0.25}>Ghost</option>
              </select>
            </label>
            <AddPart pattern={pattern} />
            <Button
              title="Save this pattern as a seamless loop"
              onClick={() =>
                void guard(async () => {
                  await useMusic.getState().saved();
                  const { settings, open } = useExport.getState();
                  open([`pattern:${pattern.id}`], { ...settings, channels: 2 });
                })
              }
            >
              Export loop
            </Button>
          </>
        )}
      </div>
      {!pattern ? (
        <p className="m-auto p-6 text-center text-text-muted">
          No patterns yet. Make one, or use Generate loop to have four written for you.
        </p>
      ) : (
        <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3">
          <StepRows
            key={pattern.id}
            song={song}
            pattern={pattern}
            playing={playing}
            velocity={velocity}
            rows={pattern.parts
              .map((p, i): [Part, number] => [p, i])
              .filter(([p]) => p.instrument.type !== "synth")}
          />
          <div className="flex flex-wrap items-center gap-2">
            {pattern.parts.map((p, i) =>
              p.instrument.type === "synth" ? (
                <Button
                  // biome-ignore lint/suspicious/noArrayIndexKey: parts are identified by position
                  key={i}
                  aria-pressed={i === synthIndex}
                  className={i === synthIndex ? "border-accent-music" : ""}
                  onClick={() => {
                    set({ part: i });
                    setOctave(null);
                  }}
                >
                  {p.name}
                </Button>
              ) : null,
            )}
            {synth && (
              <>
                <label className="flex items-center gap-1 text-text-muted">
                  Note length
                  <select
                    className={selectClass}
                    value={length}
                    onChange={(e) => setLength(Number(e.target.value))}
                  >
                    <option value={1}>1 step</option>
                    <option value={2}>2 steps</option>
                    <option value={4}>1 beat</option>
                    <option value={8}>2 beats</option>
                    <option value={16}>4 beats</option>
                  </select>
                </label>
                <label className="flex items-center gap-1 text-text-muted">
                  Octave
                  <select
                    className={selectClass}
                    value={shownOctave}
                    onChange={(e) => setOctave(Number(e.target.value))}
                  >
                    {[1, 2, 3, 4, 5, 6].map((n) => (
                      <option key={n}>{n}</option>
                    ))}
                  </select>
                </label>
              </>
            )}
          </div>
          {synth && (
            <NoteGrid
              key={`${pattern.id}:${synthIndex}`}
              song={song}
              pattern={pattern}
              playing={playing}
              velocity={velocity}
              part={synth}
              index={synthIndex}
              length={length}
              octave={shownOctave}
            />
          )}
        </div>
      )}
    </div>
  );
}
