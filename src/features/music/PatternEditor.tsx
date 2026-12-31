import {
  Copy,
  Dices,
  Eraser,
  Grid2x2,
  Lock,
  LockOpen,
  Plus,
  Repeat,
  Square,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Range } from "../../design-system/Range.tsx";
import { Segmented } from "../../design-system/Segmented.tsx";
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
import { BeatMap } from "./BeatMap.tsx";
import { isBeatRow } from "./beatmap.ts";
import {
  changePart,
  changePattern,
  cycleNote,
  framesPerStep,
  newId,
  patternSteps,
  removePattern,
  type StepMode,
  toggleNote,
} from "./edit.ts";
import { copyBar, pasteBar, repeatBar, roleOf, type Shape, suggest } from "./melody.ts";
import { NoteRoll } from "./NoteRoll.tsx";
import { Hit, settings, voice } from "./steps.tsx";
import { audition, useMusic } from "./store.ts";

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

function cellClass(step: number, playing: boolean) {
  const back = playing ? "bg-[#45484f]" : step % 4 === 0 ? "bg-elevated" : "bg-panel";
  return `relative min-w-6 max-w-12 flex-1 overflow-hidden rounded-[5px] hover:brightness-130 ${back}`;
}

type GridProps = {
  song: Song;
  pattern: Pattern;
  playing: number | null;
  velocity: number;
  mode: StepMode;
};

const ROW_HEADER = "sticky left-0 z-[1] flex w-44 shrink-0 items-center bg-bg";
const SMALL = "h-6! min-w-6! px-1!";

/** Take an instrument's notes away, or the instrument. Ctrl+Z brings either back. */
function RowActions({ pattern, part, index }: { pattern: Pattern; part: Part; index: number }) {
  const { edit, set } = useMusic();
  return (
    <>
      <Button
        variant="ghost"
        className={SMALL}
        aria-label={`Clear ${part.name}`}
        title={`Clear ${part.name}'s notes`}
        disabled={part.notes.length === 0}
        onClick={() => void edit((s) => changePart(s, pattern.id, index, { notes: [], locked: false }))}
      >
        <Eraser size={12} />
      </Button>
      <Button
        variant="ghost"
        className={SMALL}
        aria-label={`Remove ${part.name}`}
        title={`Remove ${part.name} from this pattern`}
        onClick={() => {
          set({ part: 0 });
          void edit((s) =>
            changePattern(s, pattern.id, (p) => ({ ...p, parts: p.parts.filter((_, i) => i !== index) })),
          );
        }}
      >
        <X size={12} />
      </Button>
    </>
  );
}

function StepRows({ song, pattern, playing, velocity, mode, rows }: GridProps & { rows: [Part, number][] }) {
  const { edit, set, part: chosen } = useMusic();
  const steps = patternSteps(pattern, song.beatsPerBar);
  const grid = useGrid(rows.length, steps);
  return (
    // biome-ignore lint/a11y/useSemanticElements: a grid of toggle buttons, not a data table
    <div
      role="group"
      aria-label="Drum steps"
      onKeyDown={grid.onKeyDown}
      className="w-full min-w-max space-y-1"
    >
      {rows.map(([part, index], r) => (
        <div key={index} className="flex items-center gap-1">
          <div className={ROW_HEADER}>
            <button
              type="button"
              aria-pressed={chosen === index}
              className={`h-9 min-w-0 flex-1 truncate pr-1 text-left ${chosen === index ? "" : "text-text-muted"}`}
              style={chosen === index ? { color: voice(index) } : undefined}
              onClick={() => set({ part: index })}
            >
              {part.name}
            </button>
            {isBeatRow(part) && (
              <Button
                variant="ghost"
                className={SMALL}
                aria-label={`Lock ${part.name}`}
                aria-pressed={part.locked ?? false}
                title={
                  part.locked
                    ? "Locked: the beat map leaves this row alone"
                    : "Lock this row so the beat map leaves it alone"
                }
                onClick={() => void edit((s) => changePart(s, pattern.id, index, { locked: !part.locked }))}
              >
                {part.locked ? <Lock size={12} /> : <LockOpen size={12} />}
              </Button>
            )}
            <RowActions pattern={pattern} part={part} index={index} />
          </div>
          {Array.from({ length: steps }, (_, step) => step).map((step) => {
            const note = part.notes.find((n) => n.step === step);
            return (
              <button
                key={step}
                type="button"
                aria-label={`${part.name} step ${step + 1}`}
                aria-pressed={note !== undefined}
                aria-description={note && settings(note)}
                className={`h-9 ${cellClass(step, playing === step)}`}
                {...grid.cell(r, step)}
                onClick={() => {
                  set({ part: index });
                  const notes =
                    mode === "notes" || !note
                      ? toggleNote(part.notes, { step, length: 1, pitch: 60, velocity }, false)
                      : cycleNote(part.notes, note, mode);
                  const locked = isBeatRow(part) && notes.length > 0;
                  void edit((s) => changePart(s, pattern.id, index, { notes, locked }));
                  if (!note) audition(part.instrument, 60, velocity);
                }}
              >
                {note && (
                  <Hit note={note} color={voice(index)} fill={{ height: `${note.velocity * 100}%` }} />
                )}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function AddPart({ pattern, melody }: { pattern: Pattern; melody: boolean }) {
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
      className="control"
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
      {melody ? (
        <optgroup label="Synth">
          {presets.map((p) => (
            <option key={p.name} value={`synth:${p.name}`}>
              {p.name}
            </option>
          ))}
        </optgroup>
      ) : (
        <>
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
        </>
      )}
    </select>
  );
}

export function PatternEditor({ song }: { song: Song }) {
  const { patternId, part: chosen, tab, barClip, presets, set, edit, addPattern } = useMusic();
  const [velocity, setVelocity] = useState(0.8);
  const [mode, setMode] = useState<StepMode>("notes");
  const [mapping, setMapping] = useState(false);
  const [length, setLength] = useState(2);
  const [shape, setShape] = useState<Shape>("note");
  const [keyOnly, setKeyOnly] = useState(true);
  const [ghosts, setGhosts] = useState(true);
  const [bar, setBar] = useState(0);
  const seed = useRef(0);
  const pattern = song.patterns.find((p) => p.id === patternId);
  const position = usePlayhead(`pattern:${patternId}`);
  const looping = useTransport(
    (s) => s.state.status === "playing" && (s.loaded?.startsWith("pattern:") ?? false),
  );
  const playing = position === null ? null : Math.floor(position / framesPerStep(song.tempo));
  const isSynth = (p: Part | undefined) => p?.instrument.type === "synth";
  const index = pattern ? Math.min(chosen, pattern.parts.length - 1) : -1;
  // Choosing a drum leaves the melody editor on the synth last worked on.
  const [lastSynth, setLastSynth] = useState(0);
  const synthIndex = isSynth(pattern?.parts[index])
    ? index
    : isSynth(pattern?.parts[lastSynth])
      ? lastSynth
      : (pattern?.parts.findIndex(isSynth) ?? -1);
  const synth = pattern?.parts[synthIndex] ?? null;
  /** The other melody instruments that have notes. */
  const others = (pattern?.parts ?? [])
    .map((p, i): [Part, number] => [p, i])
    .filter(([p, i]) => i !== synthIndex && isSynth(p) && p.notes.length > 0);
  if (synth && synthIndex !== lastSynth) setLastSynth(synthIndex);
  // Melodies first, unless the pattern holds only drum hits.
  const drumsOnly = synthIndex < 0 && (pattern?.parts.some((p) => p.notes.length > 0) ?? false);
  const melody = (tab ?? (drumsOnly ? "drums" : "melody")) === "melody";
  // The inspector shows the instrument being worked on.
  useEffect(() => {
    if (melody && synthIndex >= 0 && synthIndex !== index) set({ part: synthIndex });
  }, [melody, synthIndex, index, set]);
  const steps = song.beatsPerBar * 4;
  const shownBar = Math.min(bar, (pattern?.bars ?? 1) - 1);
  const change = (changes: Partial<Pattern>, tag?: string) =>
    pattern && void edit((s) => changePattern(s, pattern.id, (p) => ({ ...p, ...changes })), tag);
  const setNotes = (notes: Note[]) =>
    pattern && void edit((s) => changePart(s, pattern.id, synthIndex, { notes }));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 px-4 pb-3">
        <Button
          variant="primary"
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
          className="control"
          value={pattern?.id ?? ""}
          disabled={song.patterns.length === 0}
          onChange={(e) => {
            set({ patternId: e.target.value, part: 0, tab: null });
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
              className="control w-28"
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
                className="control"
                value={pattern.bars}
                onChange={(e) => change({ bars: Number(e.target.value) })}
              >
                {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <Segmented
              label="Editing"
              value={melody ? "melody" : "drums"}
              options={[
                ["melody", "Melody"],
                ["drums", "Drums"],
              ]}
              onChange={(value) => set({ tab: value })}
            />
            <Segmented
              label="Clicking a step changes"
              value={mode}
              options={[
                ["notes", "Notes"],
                ["velocity", "Velocity"],
                ["chance", "Chance"],
                ["roll", "Roll"],
              ]}
              onChange={setMode}
            />
            {pattern.parts.some((p) => p.notes.some((n) => n.chance !== undefined)) && (
              <Button
                title="Choose again which of the notes with a chance sound"
                onClick={() => change({ seed: (crypto.getRandomValues(new Uint32Array(1))[0] ?? 0) >>> 0 })}
              >
                <Dices size={14} /> Reroll
              </Button>
            )}
            <label className="flex items-center gap-1 text-text-muted">
              Swing
              <Range
                min={0}
                max={100}
                value={Math.round(pattern.swing * 100)}
                onChange={(e) => change({ swing: Number(e.target.value) / 100 }, "swing")}
                className="w-20"
              />
            </label>
            <label className="flex items-center gap-1 text-text-muted">
              Volume
              <select
                className="control"
                value={velocity}
                onChange={(e) => setVelocity(Number(e.target.value))}
              >
                <option value={1}>Accent</option>
                <option value={0.8}>Normal</option>
                <option value={0.5}>Soft</option>
                <option value={0.25}>Ghost</option>
              </select>
            </label>
            <AddPart pattern={pattern} melody={melody} />
            {!melody && (
              <Button aria-pressed={mapping} onClick={() => setMapping(!mapping)}>
                <Grid2x2 size={14} /> Beat map
              </Button>
            )}
            <Button
              title="Save this pattern as a seamless loop"
              onClick={() =>
                void guard(async () => {
                  if (!(await useMusic.getState().saved())) return;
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
      ) : !melody ? (
        <div className="flex min-h-0 flex-1 gap-3 px-4 pb-3">
          <div className="min-w-0 flex-1 space-y-4 overflow-auto pt-1">
            {pattern.parts.every((p) => p.notes.length === 0) && (
              <p className="text-text-muted">
                Each row is a drum and time runs from left to right. Click a square to place a hit, and press
                Loop pattern to hear them all go round.
              </p>
            )}
            <StepRows
              key={pattern.id}
              song={song}
              pattern={pattern}
              playing={playing}
              velocity={velocity}
              mode={mode}
              rows={pattern.parts
                .map((p, i): [Part, number] => [p, i])
                .filter(([p]) => p.instrument.type !== "synth")}
            />
          </div>
          {mapping && (
            <BeatMap key={pattern.id} song={song} pattern={pattern} onClose={() => setMapping(false)} />
          )}
        </div>
      ) : !synth ? (
        <div className="m-auto max-w-md space-y-3 p-6 text-center">
          <p>A melody needs an instrument to play it. Choose one to start:</p>
          <div className="flex flex-wrap justify-center gap-2">
            {presets.map((preset) => (
              <Button
                key={preset.name}
                onClick={() => {
                  set({ part: pattern.parts.length, tab: "melody" });
                  change({
                    parts: [
                      ...pattern.parts,
                      { name: preset.name, instrument: { type: "synth", patch: preset.patch }, notes: [] },
                    ],
                  });
                }}
              >
                Add {preset.name}
              </Button>
            ))}
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2 px-4 pb-3">
          <div className="flex flex-wrap items-center gap-2">
            {pattern.parts.map((p, i) =>
              p.instrument.type === "synth" ? (
                <Button
                  // biome-ignore lint/suspicious/noArrayIndexKey: parts are identified by position
                  key={i}
                  aria-pressed={i === synthIndex}
                  style={i === synthIndex ? { color: voice(i) } : undefined}
                  onClick={() => set({ part: i })}
                >
                  {p.name}
                </Button>
              ) : null,
            )}
            <RowActions pattern={pattern} part={synth} index={synthIndex} />
            <Button
              title="Writes a tune for this instrument in place of its notes. Ctrl+Z brings them back."
              onClick={() => {
                // The next tune that differs from what is there.
                const role = roleOf(synth.name);
                const now = JSON.stringify(synth.notes);
                for (let tries = 0; tries < 8; tries++) {
                  seed.current += 1;
                  const start = seed.current + (pattern.seed ?? 0);
                  const notes = suggest(song, role, pattern.bars, steps, start);
                  if (JSON.stringify(notes) !== now) return setNotes(notes);
                }
              }}
            >
              <Wand2 size={14} /> Suggest a melody
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1 text-text-muted">
              Place
              <select className="control" value={shape} onChange={(e) => setShape(e.target.value as Shape)}>
                <option value="note">Single note</option>
                <option value="chord">Chord</option>
                <option value="rich">Rich chord</option>
                <option value="octave">Note and octave</option>
              </select>
            </label>
            <label className="flex items-center gap-1 text-text-muted">
              Note length
              <select className="control" value={length} onChange={(e) => setLength(Number(e.target.value))}>
                <option value={1}>1 step</option>
                <option value={2}>2 steps</option>
                <option value={4}>1 beat</option>
                <option value={8}>2 beats</option>
                <option value={16}>4 beats</option>
              </select>
            </label>
            <label className="flex items-center gap-1 text-text-muted">
              <input type="checkbox" checked={keyOnly} onChange={(e) => setKeyOnly(e.target.checked)} />
              Only notes in key
            </label>
            {others.length > 0 && (
              <>
                <label className="flex items-center gap-1 text-text-muted">
                  <input type="checkbox" checked={ghosts} onChange={(e) => setGhosts(e.target.checked)} />
                  Show others
                </label>
                {ghosts &&
                  others.map(([p, i]) => (
                    <button
                      key={i}
                      type="button"
                      className="underline underline-offset-2"
                      style={{ color: voice(i) }}
                      title={`Scroll to ${p.name}'s notes`}
                      onClick={() =>
                        document
                          .querySelector(`[data-ghost="${i}"]`)
                          ?.scrollIntoView({ block: "center", inline: "nearest" })
                      }
                    >
                      Find {p.name}
                    </button>
                  ))}
              </>
            )}
            <span className="ml-auto text-text-muted">Bar {shownBar + 1}:</span>
            <Button onClick={() => set({ barClip: copyBar(synth.notes, shownBar, steps) })}>Copy</Button>
            <Button
              disabled={!barClip}
              onClick={() => barClip && setNotes(pasteBar(synth.notes, barClip, shownBar, steps))}
            >
              Paste
            </Button>
            <Button
              disabled={pattern.bars < 2}
              title="Make every bar the same as this one"
              onClick={() => setNotes(repeatBar(synth.notes, shownBar, pattern.bars, steps))}
            >
              Repeat
            </Button>
          </div>
          {synth.notes.length === 0 && (
            <p className="text-text-muted">
              Higher rows are higher notes and time runs from left to right. Click to place a note, or press
              Suggest a melody to have a start to change.
            </p>
          )}
          <NoteRoll
            key={`${pattern.id}:${synthIndex}`}
            song={song}
            pattern={pattern}
            part={synth}
            index={synthIndex}
            playing={playing}
            velocity={velocity}
            mode={mode}
            length={length}
            shape={shape}
            keyOnly={keyOnly}
            ghosts={ghosts}
            bar={shownBar}
            onBar={setBar}
          />
        </div>
      )}
    </div>
  );
}
