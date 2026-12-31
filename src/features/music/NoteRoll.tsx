// The melody editor: pitch upwards with a keyboard down the side, time across.
import { type KeyboardEvent, type PointerEvent, useLayoutEffect, useRef, useState } from "react";
import { type MenuEntry, openMenu } from "../../design-system/ContextMenu.tsx";
import type { Note } from "../../generated/Note.ts";
import type { Part } from "../../generated/Part.ts";
import type { Pattern } from "../../generated/Pattern.ts";
import type { Song } from "../../generated/Song.ts";
import { startDrag } from "../../lib/drag.ts";
import { useSize } from "../../lib/useSize.ts";
import { changePart, cycleNote, noteName, patternSteps, type StepMode } from "./edit.ts";
import { homeOf, inKey, putNotes, roleOf, type Shape, shapeAt } from "./melody.ts";
import { Hit, settings, voice } from "./steps.tsx";
import { audition, useMusic } from "./store.ts";

const KEYS = 56;
const ROW = 20;
const RULER = 24;
/** Narrowest a step is drawn. */
const STEP = 22;
const LOW = 24;
const HIGH = 96;

type Props = {
  song: Song;
  pattern: Pattern;
  part: Part;
  index: number;
  playing: number | null;
  velocity: number;
  mode: StepMode;
  /** Steps a new note lasts. */
  length: number;
  shape: Shape;
  /** Only rows of the key, and any other with a note on it. */
  keyOnly: boolean;
  /** Show the other melody instruments' notes, faded, behind this one's. */
  ghosts: boolean;
  /** The bar that copy and paste act on. */
  bar: number;
  onBar: (bar: number) => void;
};

/** A note being made or dragged, shown in place of the ones it replaces. */
type Draft = { from: Note[]; to: Note[] };

const id = (n: Note) => `${n.step}:${n.pitch}`;
const lasts = (n: Note) => `${n.length} ${n.length === 1 ? "step" : "steps"}`;

export function NoteRoll(props: Props) {
  const { song, pattern, part, index, velocity, mode, length, shape, keyOnly } = props;
  const { edit, set } = useMusic.getState();
  const steps = patternSteps(pattern, song.beatsPerBar);
  const perBar = song.beatsPerBar * 4;
  const scroller = useRef<HTMLDivElement>(null);
  const size = useSize(scroller);
  const width = Math.max(STEP, (size.width - KEYS) / steps);
  const others = props.ghosts
    ? pattern.parts.flatMap((p, i) =>
        i !== index && p.instrument.type === "synth" ? p.notes.map((note) => ({ note, of: i })) : [],
      )
    : [];
  // A row for every note there is, its own or another's, even out of key.
  const used = new Set([...part.notes, ...others.map((o) => o.note)].map((n) => n.pitch));
  const pitches = Array.from({ length: 128 }, (_, p) => 127 - p).filter(
    (p) => used.has(p) || (p >= LOW && p <= HIGH && (!keyOnly || inKey(song, p))),
  );
  const [draft, setDraft] = useState<Draft | null>(null);
  /** Where the keyboard is: a row and a step. */
  const [cursor, setCursor] = useState<{ pitch: number; step: number } | null>(null);
  const home = homeOf(song, roleOf(part.name));

  // Open around the notes there are, or where this instrument usually plays, and
  // take in the other instruments' notes too if they all fit.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once for each instrument shown
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const mine = part.notes.length ? part.notes.map((n) => n.pitch) : [home, home + 12];
    const all = [...mine, ...others.map((o) => o.note.pitch)];
    const rows = (of: number[]) => {
      const at = of.map((pitch) => pitches.findIndex((p) => p <= pitch));
      return [Math.min(...at), Math.max(...at)] as const;
    };
    const whole = rows(all);
    const fits = (whole[1] - whole[0] + 1) * ROW <= element.clientHeight - RULER;
    const [top, bottom] = fits ? whole : rows(mine);
    element.scrollTop = RULER + ((top + bottom + 1) * ROW) / 2 - element.clientHeight / 2;
  }, [pattern.id, index]);

  const commit = (notes: Note[]) => void edit((s) => changePart(s, pattern.id, index, { notes }));
  const hear = (pitch: number, held = length) => audition(part.instrument, pitch, velocity, held);
  const clipped = (n: Note): Note => ({ ...n, length: Math.max(1, Math.min(n.length, steps - n.step)) });
  const at = (step: number, pitch: number, held = length) =>
    shapeAt(song, pitch, shape).map((p) => clipped({ step, pitch: p, length: held, velocity }));
  const starting = (step: number, pitch: number) =>
    part.notes.find((n) => n.pitch === pitch && step >= n.step && step < n.step + n.length);
  const remove = (note: Note) => commit(part.notes.filter((n) => n !== note));
  const replace = (note: Note, by: Note) =>
    commit(
      putNotes(
        part.notes.filter((n) => n !== note),
        [clipped(by)],
      ),
    );
  /** A click on a note: taken away, or changed in whatever is being edited. */
  const press = (note: Note) => (mode === "notes" ? remove(note) : commit(cycleNote(part.notes, note, mode)));

  /** The step and row under the pointer. */
  const under = (x: number, y: number) => {
    const box = scroller.current?.getBoundingClientRect();
    const element = scroller.current;
    if (!box || !element) return null;
    const step = Math.floor((x - box.left + element.scrollLeft - KEYS) / width);
    const row = Math.floor((y - box.top + element.scrollTop - RULER) / ROW);
    const pitch = pitches[row];
    return pitch === undefined || step < 0 || step >= steps ? null : { step, row, pitch };
  };

  /** Follow a press until it is let go. */
  const drag = (
    event: PointerEvent,
    move: (steps: number, rows: number) => Draft | null,
    drop: (draft: Draft | null) => void,
  ) => {
    let now: Draft | null = null;
    startDrag(event, {
      scroller: scroller.current,
      inset: KEYS,
      move: (dx, dy) => {
        now = move(dx / width, Math.round(dy / ROW));
        setDraft(now);
      },
      drop: () => {
        setDraft(null);
        drop(now);
      },
      cancel: () => setDraft(null),
    });
  };

  const create = (event: PointerEvent) => {
    if (event.button !== 0) return;
    const spot = under(event.clientX, event.clientY);
    if (!spot) return;
    set({ part: index });
    const notes = at(spot.step, spot.pitch);
    hear(spot.pitch);
    // Dragging to the right makes it longer than usual.
    drag(
      event,
      (across) => {
        const more = Math.round(across);
        const held = more === 0 ? length : Math.max(1, more + 1);
        return { from: [], to: notes.map((n) => clipped({ ...n, length: held })) };
      },
      (done) => commit(putNotes(part.notes, done?.to ?? notes)),
    );
  };

  const grab = (event: PointerEvent, note: Note, end: boolean) => {
    event.stopPropagation();
    if (event.button !== 0) return;
    set({ part: index });
    const row = pitches.indexOf(note.pitch);
    let heard = note.pitch;
    drag(
      event,
      (across, down) => {
        const by = Math.round(across);
        if (end) return { from: [note], to: [clipped({ ...note, length: note.length + by })] };
        const pitch = pitches[Math.max(0, Math.min(pitches.length - 1, row + down))] as number;
        const step = Math.max(0, Math.min(steps - 1, note.step + by));
        if (pitch !== heard) {
          heard = pitch;
          hear(pitch, note.length);
        }
        return { from: [note], to: [clipped({ ...note, step, pitch })] };
      },
      (done) => {
        const moved = done?.to[0];
        if (!moved) press(note);
        else if (id(moved) !== id(note) || moved.length !== note.length) replace(note, moved);
      },
    );
  };

  const noteMenu = (note: Note): MenuEntry[] => [
    { label: "Delete note", keys: "Del", run: () => remove(note) },
    { label: "Longer", run: () => replace(note, { ...note, length: note.length + 1 }) },
    {
      label: "Shorter",
      disabled: note.length <= 1,
      run: () => replace(note, { ...note, length: note.length - 1 }),
    },
    "separator",
    { label: "Change volume", run: () => commit(cycleNote(part.notes, note, "velocity")) },
    { label: "Change chance", run: () => commit(cycleNote(part.notes, note, "chance")) },
    { label: "Change roll", run: () => commit(cycleNote(part.notes, note, "roll")) },
  ];

  const onKey = (event: KeyboardEvent) => {
    const spot = cursor ?? { pitch: pitches.find((p) => p <= home) ?? home, step: 0 };
    const note = starting(spot.step, spot.pitch);
    const row = pitches.indexOf(spot.pitch);
    const [across, down] = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }[event.key] ?? [0, 0];
    if (event.shiftKey && across && note) replace(note, { ...note, length: note.length + across });
    else if (across || down) {
      const next = {
        step: Math.max(0, Math.min(steps - 1, spot.step + (across as number))),
        pitch: pitches[Math.max(0, Math.min(pitches.length - 1, row + (down as number)))] as number,
      };
      setCursor(next);
      const element = scroller.current;
      const top = RULER + pitches.indexOf(next.pitch) * ROW;
      if (
        element &&
        (top < element.scrollTop + RULER || top + ROW > element.scrollTop + element.clientHeight)
      )
        element.scrollTop = top - element.clientHeight / 2;
    } else if (event.key === "Enter") {
      setCursor(spot);
      if (note) press(note);
      else {
        hear(spot.pitch);
        commit(putNotes(part.notes, at(spot.step, spot.pitch)));
      }
    } else if ((event.key === "Delete" || event.key === "Backspace") && note) remove(note);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  const color = voice(index);
  const shown = draft ? [...part.notes.filter((n) => !draft.from.includes(n)), ...draft.to] : part.notes;
  const height = pitches.length * ROW;
  const spot = cursor && pitches.includes(cursor.pitch) ? cursor : null;

  return (
    <div ref={scroller} data-testid="roll" className="min-h-40 flex-1 overflow-auto rounded-2xl bg-canvas">
      <div style={{ width: KEYS + steps * width, height: RULER + height }} className="relative">
        {/* Bar numbers, which also choose the bar that copy and paste act on. */}
        <div className="sticky top-0 z-20 flex bg-bg" style={{ height: RULER, paddingLeft: KEYS }}>
          {Array.from({ length: pattern.bars }, (_, bar) => bar).map((bar) => (
            <button
              key={bar}
              type="button"
              aria-label={`Bar ${bar + 1}`}
              aria-pressed={props.bar === bar}
              onClick={() => props.onBar(bar)}
              className="shrink-0 border-l border-border pl-1.5 text-left text-text-muted aria-pressed:bg-elevated aria-pressed:text-text"
              style={{ width: perBar * width }}
            >
              {bar + 1}
            </button>
          ))}
        </div>
        <div className="flex">
          <div className="sticky left-0 z-10 shrink-0 bg-bg" style={{ width: KEYS }}>
            {pitches.map((pitch) => {
              const black = [1, 3, 6, 8, 10].includes(pitch % 12);
              return (
                <button
                  key={pitch}
                  type="button"
                  tabIndex={-1}
                  aria-label={`Hear ${noteName(pitch)}`}
                  onClick={() => hear(pitch)}
                  className={`block w-full border-b border-bg pr-1.5 text-right text-[11px] ${black ? "bg-elevated text-text-muted" : "bg-[#d9d9d6] text-bg"} ${pitch % 12 === song.key ? "font-bold" : ""}`}
                  style={{ height: ROW }}
                >
                  {noteName(pitch)}
                </button>
              );
            })}
          </div>
          {/* The grid: the keyboard moves a cursor over it, the pointer draws on it. */}
          <div
            role="application"
            // biome-ignore lint/a11y/noNoninteractiveTabindex: the arrow keys move a cursor
            tabIndex={0}
            aria-label={`${part.name} notes`}
            aria-description={`Arrow keys move, Enter places or removes a note, Shift and an arrow changes its length.${spot ? ` Cursor on ${noteName(spot.pitch)}, step ${spot.step + 1}.` : ""}`}
            className="relative cursor-crosshair touch-none select-none"
            style={{ width: steps * width, height }}
            onPointerDown={create}
            onKeyDown={onKey}
            onContextMenu={(event) => {
              const here = under(event.clientX, event.clientY);
              if (!here) return;
              openMenu(event, "Notes", [
                {
                  label: `Add ${noteName(here.pitch)}`,
                  run: () => commit(putNotes(part.notes, at(here.step, here.pitch))),
                },
                {
                  label: "Clear this bar",
                  run: () =>
                    commit(
                      part.notes.filter(
                        (n) => Math.floor(n.step / perBar) !== Math.floor(here.step / perBar),
                      ),
                    ),
                },
              ]);
            }}
          >
            {pitches.map((pitch, row) => (
              <div
                key={pitch}
                data-row={noteName(pitch)}
                className={`absolute inset-x-0 border-b border-bg ${pitch % 12 === song.key ? "bg-[#2c2e34]" : inKey(song, pitch) ? "bg-panel" : "bg-canvas"}`}
                style={{ top: row * ROW, height: ROW }}
              />
            ))}
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0"
              style={{
                backgroundImage: [perBar, 4, 1]
                  .map((every, i) => {
                    const line = ["#6b6f78", "#45484f", "#26282d"][i];
                    return `repeating-linear-gradient(90deg, ${line} 0 1px, transparent 1px ${every * width}px)`;
                  })
                  .join(","),
              }}
            />
            {props.playing !== null && props.playing < steps && (
              <div
                aria-hidden
                className="pointer-events-none absolute inset-y-0 bg-text/10"
                style={{ left: props.playing * width, width }}
              />
            )}
            {spot && (
              <div
                aria-hidden
                className="pointer-events-none absolute rounded-[5px] outline-2 outline-text"
                style={{
                  left: spot.step * width,
                  top: pitches.indexOf(spot.pitch) * ROW,
                  width,
                  height: ROW,
                }}
              />
            )}
            {/* Other instruments: there to write against, not to be touched. */}
            {others.map(({ note, of }) => (
              <div
                key={`${of}:${id(note)}`}
                aria-hidden
                data-ghost={of}
                className="pointer-events-none absolute rounded-[5px] border opacity-40"
                style={{
                  left: note.step * width + 1,
                  top: pitches.indexOf(note.pitch) * ROW + 3,
                  width: note.length * width - 2,
                  height: ROW - 6,
                  borderColor: voice(of),
                  background: `color-mix(in srgb, ${voice(of)} 45%, transparent)`,
                }}
              />
            ))}
            {shown.map((note) => (
              <button
                key={id(note)}
                type="button"
                tabIndex={-1}
                aria-label={`${noteName(note.pitch)} step ${note.step + 1}`}
                aria-pressed
                aria-description={`${lasts(note)}, ${settings(note)}`}
                title="Drag to move, drag the end to lengthen, click to remove"
                className="absolute cursor-grab overflow-hidden rounded-[5px]"
                style={{
                  left: note.step * width + 1,
                  top: pitches.indexOf(note.pitch) * ROW + 1,
                  width: note.length * width - 2,
                  height: ROW - 2,
                }}
                onPointerDown={(event) => grab(event, note, false)}
                onContextMenu={(event) => openMenu(event, noteName(note.pitch), noteMenu(note))}
                onClick={(event) => {
                  // Pointer presses are handled above; this is the keyboard or a screen reader.
                  if (event.detail === 0) press(note);
                }}
              >
                <Hit
                  note={note}
                  color={color}
                  fill={{ height: "100%", opacity: 0.4 + 0.6 * note.velocity }}
                />
                <span
                  aria-hidden
                  data-testid="note-end"
                  className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize bg-bg/40"
                  onPointerDown={(event) => grab(event, note, true)}
                />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
