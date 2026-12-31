import { Dices, Undo2, X } from "lucide-react";
import { type KeyboardEvent, type PointerEvent, useRef, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Range } from "../../design-system/Range.tsx";
import type { Pattern } from "../../generated/Pattern.ts";
import type { Song } from "../../generated/Song.ts";
import { useTransport } from "../../lib/transport.ts";
import {
  BEAT_DEFAULTS,
  BEAT_LANES,
  BEAT_STYLES,
  type BeatSettings,
  restoreBeat,
  styleOf,
  withStyle,
  writeBeat,
} from "./beatmap.ts";
import { changePattern } from "./edit.ts";
import { useMusic } from "./store.ts";

const within = (v: number) => Math.min(1, Math.max(0, Math.round(v * 100) / 100));
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowDown: [0, -1],
  ArrowUp: [0, 1],
};
const EDGES: [string, string][] = [
  ["top-1 left-1/2 -translate-x-1/2", "Energetic"],
  ["bottom-1 left-1/2 -translate-x-1/2", "Gentle"],
  ["top-1/2 left-2 -translate-y-1/2", "Steady"],
  ["top-1/2 right-2 -translate-y-1/2", "Off-beat"],
];
const SLIDERS = [
  ["kick", "Kick", "the low thump"],
  ["snare", "Snare", "the sharp crack"],
  ["hat", "Hats", "quick ticks"],
  ["openHat", "Open hat", "a longer hiss"],
  ["clap", "Claps", "hand claps"],
  ["toms", "Toms", "fills at the end of a phrase"],
  ["cymbal", "Cymbal", "a crash at the start"],
  ["variation", "Change", "how much the bars differ"],
] as const;

/** Start the pattern going round, and catch up with edits made while it was starting. */
let starting = false;
async function hear(patternId: string) {
  const { state, loaded } = useTransport.getState();
  if (starting || (state.status === "playing" && loaded === `pattern:${patternId}`)) return;
  starting = true;
  const current = () => useMusic.getState().song?.patterns.find((p) => p.id === patternId);
  try {
    for (let tries = 0; tries < 3; tries++) {
      const heard = current();
      await useMusic.getState().play();
      if (current() === heard) break;
    }
  } finally {
    starting = false;
  }
}

/** Make a drum rhythm by moving about a map of grooves. */
export function BeatMap({ song, pattern, onClose }: { song: Song; pattern: Pattern; onClose: () => void }) {
  const { edit, set } = useMusic();
  const settings = useMusic((s) => s.beats[pattern.id]) ?? BEAT_DEFAULTS;
  const gesture = useRef(0);
  const [sound, setSound] = useState(true);
  const before = useMusic((s) => s.beatBefore[pattern.id]);
  const undoBeat = () => {
    const { [pattern.id]: was, ...rest } = useMusic.getState().beatBefore;
    if (!was) return;
    set({ beatBefore: rest });
    void edit((s) => changePattern(s, pattern.id, (p) => restoreBeat(p, was)));
  };

  // Only a change the user makes writes notes, so opening the map is harmless.
  const change = (changes: Partial<BeatSettings> | ((now: BeatSettings) => BeatSettings), tag: string) => {
    const current = useMusic.getState().beats[pattern.id] ?? BEAT_DEFAULTS;
    const next = typeof changes === "function" ? changes(current) : { ...current, ...changes };
    const { beats, beatBefore, song: now } = useMusic.getState();
    set({ beats: { ...beats, [pattern.id]: next } });
    const parts = now?.patterns.find((p) => p.id === pattern.id)?.parts;
    if (parts && !beatBefore[pattern.id]) set({ beatBefore: { ...beatBefore, [pattern.id]: parts } });
    void edit((s) => {
      const written = changePattern(s, pattern.id, (p) => writeBeat(p, next, song.beatsPerBar));
      const unchanged = written.patterns.every((p, i) => p === s.patterns[i]);
      return unchanged ? s : written;
    }, tag);
    // The song holds the new beat as soon as the edit is made.
    if (sound) void hear(pattern.id);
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

  /** A drum whose row was edited by hand, which the map leaves alone. */
  const locked = (setting: string) =>
    pattern.parts.some(
      (part) =>
        part.locked &&
        part.instrument.type === "drum" &&
        BEAT_LANES.some(
          (l) =>
            l.setting === setting && part.instrument.type === "drum" && l.voice === part.instrument.voice,
        ),
    );

  return (
    <section
      aria-label="Beat map"
      className="flex w-52 shrink-0 flex-col gap-3 overflow-y-auto rounded-2xl bg-panel p-3"
    >
      <div className="flex items-center justify-between">
        <h3 className="font-semibold">Beat map</h3>
        <button type="button" aria-label="Close beat map" className="text-text-muted" onClick={onClose}>
          <X size={16} />
        </button>
      </div>
      <p className="text-text-muted">Pick a style or drag the dot, and drums are written for you.</p>
      <select
        aria-label="Beat style"
        className="control"
        value={styleOf(settings) ?? ""}
        onChange={(e) => change((now) => withStyle(now, e.target.value), "")}
      >
        <option value="" disabled>
          Choose a style…
        </option>
        {BEAT_STYLES.map((style) => (
          <option key={style.name}>{style.name}</option>
        ))}
      </select>
      <div
        role="application"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the arrow keys move the dot
        tabIndex={0}
        aria-label="Beat pad"
        aria-description={`${Math.round(settings.x * 100)}% off-beat, ${Math.round(settings.y * 100)}% energetic. Arrow keys move the dot.`}
        className="dots relative size-36 shrink-0 self-center cursor-crosshair touch-none select-none rounded-2xl bg-bg"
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
        {EDGES.map(([place, name]) => (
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
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={sound} onChange={(e) => setSound(e.target.checked)} />
        Play while I change it
      </label>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={!before}
          title="Bring back the drums as they were before the map changed them"
          onClick={undoBeat}
        >
          <Undo2 size={14} /> Undo beat
        </Button>
        <Button
          disabled={settings.variation === 0}
          title={settings.variation === 0 ? "Raise Change first" : "Make the bars differ another way"}
          onClick={() => change({ seed: settings.seed + 1 }, "")}
        >
          <Dices size={14} /> New variation
        </Button>
      </div>
      <p className="text-text-muted">How much of each drum:</p>
      {SLIDERS.map(([name, label, what]) => (
        <label key={name} className="block">
          <span>{label}</span>{" "}
          <span className="text-text-muted">{locked(name) ? "locked: edited by hand" : what}</span>
          <Range
            aria-label={label}
            className="w-full disabled:opacity-40"
            disabled={locked(name) && name !== "toms"}
            min={0}
            max={100}
            value={Math.round((settings[name] ?? 0) * 100)}
            onChange={(e) => change({ [name]: Number(e.target.value) / 100 }, `beat:${name}`)}
          />
        </label>
      ))}
    </section>
  );
}
