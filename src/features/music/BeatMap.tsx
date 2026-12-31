import { Dices, Undo2 } from "lucide-react";
import { type KeyboardEvent, type PointerEvent, useRef } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Range } from "../../design-system/Range.tsx";
import type { Pattern } from "../../generated/Pattern.ts";
import type { Song } from "../../generated/Song.ts";
import { BEAT_DEFAULTS, type BeatSettings, restoreBeat, writeBeat } from "./beatmap.ts";
import { changePattern } from "./edit.ts";
import { useMusic } from "./store.ts";

const within = (v: number) => Math.min(1, Math.max(0, Math.round(v * 100) / 100));
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowDown: [0, -1],
  ArrowUp: [0, 1],
};
const CORNERS: [string, string][] = [
  ["bottom-1 left-2", "Calm"],
  ["right-2 bottom-1", "Broken"],
  ["top-1 left-2", "Driving"],
  ["top-1 right-2", "Busy"],
];
const SLIDERS = [
  ["kick", "Kick"],
  ["snare", "Snare"],
  ["hat", "Hats"],
  ["variation", "Variation"],
] as const;

/** Make a drum rhythm by moving about a map of grooves. */
export function BeatMap({ song, pattern }: { song: Song; pattern: Pattern }) {
  const { edit, set } = useMusic();
  const settings = useMusic((s) => s.beats[pattern.id]) ?? BEAT_DEFAULTS;
  const gesture = useRef(0);
  const before = useMusic((s) => s.beatBefore[pattern.id]);
  const undoBeat = () => {
    const { [pattern.id]: was, ...rest } = useMusic.getState().beatBefore;
    if (!was) return;
    set({ beatBefore: rest });
    void edit((s) => changePattern(s, pattern.id, (p) => restoreBeat(p, was)));
  };

  // Only a change the user makes writes notes, so opening the map is harmless.
  const change = (changes: Partial<BeatSettings>, tag: string) => {
    const next = { ...(useMusic.getState().beats[pattern.id] ?? BEAT_DEFAULTS), ...changes };
    const { beats, beatBefore, song: now } = useMusic.getState();
    set({ beats: { ...beats, [pattern.id]: next } });
    const parts = now?.patterns.find((p) => p.id === pattern.id)?.parts;
    if (parts && !beatBefore[pattern.id]) set({ beatBefore: { ...beatBefore, [pattern.id]: parts } });
    void edit((s) => {
      const written = changePattern(s, pattern.id, (p) => writeBeat(p, next, song.beatsPerBar));
      const unchanged = written.patterns.every((p, i) => p === s.patterns[i]);
      return unchanged ? s : written;
    }, tag);
  };

  const move = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    if (!box.width || !box.height) return;
    change(
      {
        x: within((event.clientX - box.left) / box.width),
        y: within(1 - (event.clientY - box.top) / box.height),
      },
      // One drag is one step of undo.
      `drag:beat:${gesture.current}`,
    );
  };
  const key = (event: KeyboardEvent) => {
    const arrow = ARROWS[event.key];
    if (!arrow) return;
    event.preventDefault();
    event.stopPropagation();
    const by = event.shiftKey ? 0.25 : 0.05;
    change({ x: within(settings.x + arrow[0] * by), y: within(settings.y + arrow[1] * by) }, "beat:pad");
  };

  return (
    <section aria-label="Beat map" className="flex flex-wrap items-center gap-4 rounded-2xl bg-panel p-3">
      <div
        role="application"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the arrow keys move the dot
        tabIndex={0}
        aria-label="Beat pad"
        aria-description={`${Math.round(settings.x * 100)}% broken, ${Math.round(settings.y * 100)}% driving. Arrow keys move the dot.`}
        className="dots relative size-40 shrink-0 cursor-crosshair touch-none select-none rounded-2xl bg-bg"
        onKeyDown={key}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          event.currentTarget.focus();
          gesture.current++;
          move(event);
        }}
        onPointerMove={(event) => event.buttons & 1 && move(event)}
      >
        {CORNERS.map(([place, name]) => (
          <span key={name} className={`pointer-events-none absolute text-text-muted ${place}`}>
            {name}
          </span>
        ))}
        <span
          aria-hidden
          className="pointer-events-none absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-text bg-accent shadow-lg shadow-black/60"
          style={{ left: `${settings.x * 100}%`, top: `${(1 - settings.y) * 100}%` }}
        />
      </div>
      <div className="grid grid-cols-[auto_10rem] items-center gap-x-2 gap-y-1 text-text-muted">
        {SLIDERS.map(([name, label]) => (
          <label key={name} className="contents">
            {label}
            <Range
              min={0}
              max={100}
              value={Math.round(settings[name] * 100)}
              onChange={(e) => change({ [name]: Number(e.target.value) / 100 }, `beat:${name}`)}
            />
          </label>
        ))}
      </div>
      <div className="flex max-w-56 flex-col items-start gap-2">
        <Button
          disabled={settings.variation === 0}
          title={settings.variation === 0 ? "Raise Variation first" : "Stray from the map a different way"}
          onClick={() => change({ seed: settings.seed + 1 }, "")}
        >
          <Dices size={14} /> New variation
        </Button>
        <Button
          disabled={!before}
          title="Bring back the drums as they were before the map changed them"
          onClick={undoBeat}
        >
          <Undo2 size={14} /> Undo beat
        </Button>
        <p className="text-text-muted">
          Drag the dot to write a drum beat into the kick, snare and closed hat rows. A row you have edited by
          hand is locked and left alone.
        </p>
      </div>
    </section>
  );
}
