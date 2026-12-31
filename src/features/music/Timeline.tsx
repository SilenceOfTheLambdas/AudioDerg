import { Trash2 } from "lucide-react";
import { memo, type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { Button } from "../../design-system/Button.tsx";
import { openMenu } from "../../design-system/ContextMenu.tsx";
import { Range } from "../../design-system/Range.tsx";
import { Waveform } from "../../design-system/Waveform.tsx";
import type { Pattern } from "../../generated/Pattern.ts";
import type { Song } from "../../generated/Song.ts";
import type { SongClip } from "../../generated/SongClip.ts";
import type { Track } from "../../generated/Track.ts";
import { startDrag } from "../../lib/drag.ts";
import { RATE } from "../../lib/format.ts";
import { useCarry } from "../library/dragging.ts";
import { useLibrary } from "../library/store.ts";
import { usePlayhead } from "../sfx/SoundStudio.tsx";
import {
  changeTrack,
  findClip,
  fits,
  framesPerStep,
  newId,
  patternFrames,
  patternSteps,
  placeClip,
  snapEdge,
  snapFrames,
  snapMove,
  snapTo,
  songFrames,
  trimClip,
} from "./edit.ts";
import { clipMenu, timeMenu, trackMenu } from "./menus.ts";
import { openClip } from "./openClip.ts";
import { useMusic } from "./store.ts";

/** How near, in pixels, a clip edge pulls another to it. */
const PULL = 10;
const HEADER = "w-56 shrink-0 bg-bg";
const ROW = 72;
/** Longest audio, in pixels, drawn whole so that trimming only crops it. */
const WHOLE = 8000;

/** Where the clip being dragged would land. Only that clip listens. */
type Ghost = {
  id: string;
  trackId: string;
  start: number;
  sourceIn: number;
  length: number;
  /** False on top of another clip, where it cannot be dropped. */
  free: boolean;
};
const useGhost = create<{ ghost: Ghost | null }>(() => ({ ghost: null }));

/** The scrolling area around the timeline, and the headers that cover its left. */
function scrolling(element: Element) {
  const scroller = element.closest<HTMLElement>("[data-timeline]");
  return { scroller, inset: scroller?.querySelector("[data-headers]")?.clientWidth ?? 0 };
}

/** Bar and beat, both counted from 1. */
function barAndBeat(song: Song, frames: number) {
  const beats = frames / (framesPerStep(song.tempo) * 4);
  const bar = Math.floor(beats / song.beatsPerBar + 1e-6);
  const beat = Math.max(0, beats - bar * song.beatsPerBar) + 1;
  return `${bar + 1}:${Number(beat.toFixed(2))}`;
}

function Ruler({ song, width, toPx }: { song: Song; width: number; toPx: (frames: number) => number }) {
  const zoom = useMusic((m) => m.zoom);
  const snap = useMusic((m) => m.snap);
  const { edit, seek } = useMusic.getState();
  const [region, setRegion] = useState<[number, number] | null>(null);
  const bar = framesPerStep(song.tempo) * 4 * song.beatsPerBar;
  const bars = Math.ceil(width / toPx(bar));
  // Fewer labels when zoomed out.
  const every = Math.max(1, Math.ceil(36 / toPx(bar)));
  const shown = region ?? song.loopRegion;
  const toFrames = (px: number) => (px / zoom) * RATE;

  const pointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const origin = toFrames(event.clientX - event.currentTarget.getBoundingClientRect().left);
    let chosen: [number, number] | null = null;
    startDrag(event, {
      ...scrolling(event.currentTarget),
      move: (dx, _, { shiftKey }) => {
        const by = shiftKey ? "off" : snap;
        const a = snapTo(song, by, origin);
        const b = snapTo(song, by, origin + toFrames(dx));
        chosen = a === b ? null : [Math.min(a, b), Math.max(a, b)];
        setRegion(chosen);
      },
      drop: () => {
        setRegion(null);
        if (chosen) void edit((s) => ({ ...s, loopRegion: chosen }));
        else void seek(snapTo(song, snap, origin));
      },
      cancel: () => setRegion(null),
    });
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the playhead inside takes the keyboard
    <div
      data-testid="ruler"
      className="relative h-7 cursor-text bg-bg"
      style={{ width }}
      onPointerDown={pointerDown}
      onContextMenu={(e) => {
        const at = toFrames(e.clientX - e.currentTarget.getBoundingClientRect().left);
        openMenu(e, "Timeline", timeMenu(song, snapTo(song, snap, Math.max(0, at))));
      }}
    >
      {Array.from({ length: bars }, (_, i) => i).map((i) =>
        i % every === 0 ? (
          <span
            key={i}
            className="absolute top-0 h-full pl-1.5 text-text-muted"
            style={{ left: toPx(i * bar) }}
          >
            {i + 1}
          </span>
        ) : null,
      )}
      {shown && (
        <span
          data-testid="loop-region"
          className="absolute bottom-0.5 h-1.5 rounded-full bg-accent"
          style={{ left: toPx(shown[0]), width: toPx(shown[1] - shown[0]) }}
        />
      )}
      <Handle song={song} toFrames={toFrames} toPx={toPx} />
    </div>
  );
}

/** The playhead on the ruler. It alone follows playback. */
function Handle({
  song,
  toFrames,
  toPx,
}: {
  song: Song;
  toFrames: (px: number) => number;
  toPx: (frames: number) => number;
}) {
  const snap = useMusic((m) => m.snap);
  const cursor = useMusic((m) => m.cursor);
  const playhead = usePlayhead("song");
  const { set, seek } = useMusic.getState();

  const scrub = (event: ReactPointerEvent) => {
    event.stopPropagation();
    const from = cursor;
    let to = from;
    startDrag(event, {
      ...scrolling(event.currentTarget),
      move: (dx, _, { shiftKey }) => {
        to = Math.max(0, snapTo(song, shiftKey ? "off" : snap, from + toFrames(dx)));
        set({ cursor: to });
      },
      drop: () => void seek(to),
      cancel: () => set({ cursor: from }),
    });
  };

  return (
    <button
      type="button"
      aria-label="Playhead"
      title="Drag to scrub. Arrow keys move by the snap size."
      className="absolute top-0 -ml-1.5 h-full w-3 cursor-ew-resize touch-none rounded-full bg-text"
      style={{ left: toPx(playhead ?? cursor) }}
      onPointerDown={scrub}
      onKeyDown={(e) => {
        const way = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
        if (!way) return;
        e.preventDefault();
        void seek(snapTo(song, snap, cursor + way * Math.max(snapFrames(song, snap), RATE / 10)));
      }}
    />
  );
}

/** The playhead across one lane. */
function Playhead({ toPx }: { toPx: (frames: number) => number }) {
  const cursor = useMusic((m) => m.cursor);
  const playhead = usePlayhead("song");
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute inset-y-0 w-px bg-text"
      style={{ left: toPx(playhead ?? cursor) }}
    />
  );
}

/** Where the sound carried from the library would sit on this lane. */
function Arriving({ trackId, toPx }: { trackId: string | null; toPx: (frames: number) => number }) {
  const landing = useCarry((c) => (c.landing && c.landing.trackId === trackId ? c.landing : null));
  const name = useCarry((c) => c.carried?.name);
  const song = useMusic((m) => m.song);
  if (!landing || !song) return null;
  return (
    <span
      data-testid="arriving"
      className={`pointer-events-none absolute top-1 z-[2] truncate rounded-lg border border-dashed px-2 py-1 ${landing.free ? "border-text bg-text/10" : "border-warning bg-warning/10"}`}
      style={{ left: toPx(landing.start), width: Math.max(6, toPx(landing.length)), height: ROW - 8 }}
    >
      {name}{" "}
      <span className="text-text-muted">{landing.free ? barAndBeat(song, landing.start) : "occupied"}</span>
    </span>
  );
}

const TrackHeader = memo(function TrackHeader({ track, selected }: { track: Track; selected: boolean }) {
  const { edit, set } = useMusic.getState();
  const change = (changes: Partial<Track>, tag?: string) =>
    void edit((s) => changeTrack(s, track.id, changes), tag && `${tag}:${track.id}`);
  /** Set while a fader is held, so that the whole drag is one step of undo. */
  const held = useRef("");
  const fader = {
    onPointerDown: () => {
      held.current = `drag:${newId()}:`;
    },
    onPointerUp: () => {
      held.current = "";
    },
    onPointerCancel: () => {
      held.current = "";
    },
  };
  const toggle = (name: "mute" | "solo", letter: string, label: string) => (
    <Button
      aria-label={`${label} ${track.name}`}
      aria-pressed={track[name]}
      className={"h-5! min-w-6! px-0! text-xs aria-pressed:bg-warning! aria-pressed:text-bg!"}
      onClick={() => change({ [name]: !track[name] })}
    >
      {letter}
    </Button>
  );
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: selecting also happens on focus of any control
    <fieldset
      aria-label={`Track ${track.name}`}
      className={`${HEADER} flex flex-col justify-center min-w-0 gap-0.5 rounded-xl px-2.5 ${selected ? "bg-panel" : ""}`}
      style={{ height: ROW }}
      onClick={() => set({ trackId: track.id, clipId: null })}
      onFocus={() => set({ trackId: track.id })}
      onContextMenu={(e) => {
        // The name field keeps the system's menu.
        if (e.target instanceof HTMLInputElement && e.target.type === "text") return;
        const { song } = useMusic.getState();
        if (!song) return;
        set({ trackId: track.id, clipId: null });
        openMenu(e, `Track ${track.name}`, trackMenu(song, track.id));
      }}
    >
      <div className="flex items-center gap-1">
        <input
          type="color"
          aria-label={`${track.name} colour`}
          value={track.color}
          onChange={(e) => change({ color: e.target.value }, "color")}
          className="swatch size-3.5 shrink-0 rounded-full"
        />
        <input
          aria-label="Track name"
          type="text"
          data-track-name={track.id}
          defaultValue={track.name}
          key={track.name}
          onBlur={(e) => {
            const name = e.target.value.trim();
            if (name && name !== track.name) change({ name });
          }}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          className="h-5 w-0 min-w-0 flex-1 rounded-md bg-transparent px-1 font-semibold hover:bg-elevated"
        />
        {toggle("mute", "M", "Mute")}
        {toggle("solo", "S", "Solo")}
        <Button
          variant="ghost"
          aria-label={`Delete ${track.name}`}
          className="h-5! min-w-5! px-1!"
          onClick={() => void edit((s) => ({ ...s, tracks: s.tracks.filter((t) => t.id !== track.id) }))}
        >
          <Trash2 size={12} />
        </Button>
      </div>
      <label className="flex items-center gap-1 text-text-muted">
        <span className="w-7">Vol</span>
        <Range
          aria-label={`${track.name} volume`}
          min={-60}
          max={6}
          step={0.5}
          value={track.gainDb}
          {...fader}
          onChange={(e) => change({ gainDb: Number(e.target.value) }, `${held.current}gain`)}
          onDoubleClick={() => change({ gainDb: 0 })}
          className="min-w-0 flex-1"
        />
        <span className="w-12 text-right">{track.gainDb <= -60 ? "off" : `${track.gainDb.toFixed(1)}`}</span>
      </label>
      <label className="flex items-center gap-1 text-text-muted">
        <span className="w-7">Pan</span>
        <Range
          aria-label={`${track.name} pan`}
          min={-100}
          max={100}
          centred
          value={Math.round(track.pan * 100)}
          {...fader}
          onChange={(e) => change({ pan: Number(e.target.value) / 100 }, `${held.current}pan`)}
          onDoubleClick={() => change({ pan: 0 })}
          className="min-w-0 flex-1"
        />
        <span className="w-12 text-right">
          {track.pan === 0 ? "C" : `${track.pan < 0 ? "L" : "R"}${Math.abs(Math.round(track.pan * 100))}`}
        </span>
      </label>
    </fieldset>
  );
});

/** The notes of a pattern, small: pitch upwards, time across. */
const Notes = memo(function Notes(props: {
  pattern: Pattern;
  beatsPerBar: number;
  color: string;
  left: number;
  width: number;
}) {
  const { pattern } = props;
  const steps = patternSteps(pattern, props.beatsPerBar);
  const pitched = pattern.parts.flatMap((p) => (p.instrument.type === "synth" ? p.notes : []));
  const low = Math.min(...pitched.map((n) => n.pitch));
  const span = Math.max(1, Math.max(...pitched.map((n) => n.pitch)) - low);
  const beats = pattern.parts.filter((p) => p.instrument.type !== "synth");
  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${steps} 30`}
      preserveAspectRatio="none"
      className="pointer-events-none absolute bottom-1 h-9"
      style={{ left: props.left, width: props.width, fill: props.color }}
    >
      {pitched.map((n) => (
        <rect
          key={`${n.step}:${n.pitch}:${n.length}`}
          x={n.step}
          y={26 - ((n.pitch - low) / span) * 24}
          width={n.length - 0.15}
          height={3}
        />
      ))}
      {beats.map((part, row) =>
        part.notes.map((n) => (
          <rect
            // biome-ignore lint/suspicious/noArrayIndexKey: parts are identified by position
            key={`${row}:${n.step}`}
            x={n.step}
            y={(row / beats.length) * 28 + 1}
            width={0.6}
            height={Math.min(4, 24 / beats.length)}
          />
        )),
      )}
    </svg>
  );
});

/** Move or trim a clip, following the pointer until it is dropped. */
function dragClip(event: ReactPointerEvent, id: string, edge?: "start" | "end") {
  const { song, snap, zoom, set, edit } = useMusic.getState();
  const found = song && findClip(song, id);
  if (!song || !found) return;
  const { track, clip } = found;
  set({ clipId: id, trackId: track.id });
  const row = song.tracks.indexOf(track);
  const end = clip.start + clip.length;
  const reach = (PULL / zoom) * RATE;
  let ghost: Ghost | null = null;
  const show = (next: Ghost | null) => {
    ghost = next;
    useGhost.setState({ ghost });
  };
  startDrag(event, {
    ...scrolling(event.currentTarget),
    move: (dx, dy, { shiftKey }) => {
      const delta = (dx / zoom) * RATE;
      // Shift places it exactly where the pointer is.
      const free = Math.max(0, Math.round((edge === "end" ? end : clip.start) + delta));
      if (edge) {
        const frame = shiftKey ? free : snapEdge(song, snap, track, clip, edge, free, reach);
        const next = trimClip(song, id, edge, frame);
        // Running into a neighbour: stay at the last length that fitted.
        const trimmed = next !== song && findClip(next, id)?.clip;
        if (trimmed) show({ ...trimmed, trackId: track.id, free: true });
      } else {
        const lane = Math.max(0, Math.min(song.tracks.length - 1, row + Math.round(dy / ROW)));
        const target = song.tracks[lane] as Track;
        const start = shiftKey ? free : snapMove(song, snap, target, clip, free, reach);
        show({ ...clip, trackId: target.id, start, free: fits(target, { ...clip, start }) });
      }
    },
    drop: () => {
      const done = ghost;
      show(null);
      if (!done?.free) return;
      const unmoved = done.trackId === track.id && done.start === clip.start && done.length === clip.length;
      if (unmoved) return;
      // Applied to the song as it is now, which may have changed meanwhile.
      void edit((s) => {
        const now = findClip(s, id);
        if (!now) return s;
        if (edge) return trimClip(s, id, edge, edge === "start" ? done.start : done.start + done.length);
        return placeClip(s, done.trackId, { ...now.clip, start: done.start });
      });
    },
    cancel: () => show(null),
  });
}

const Clip = memo(function Clip({
  track,
  clip,
  row,
  song,
  zoom,
}: {
  track: Track;
  clip: SongClip;
  row: number;
  /** For its timing and patterns; see `same`. */
  song: Song;
  zoom: number;
}) {
  const { set, edit, duplicate, remove } = useMusic.getState();
  const selected = useMusic((m) => m.clipId === clip.id);
  const ghost = useGhost((g) => (g.ghost?.id === clip.id ? g.ghost : null));
  const found = useLibrary((s) =>
    clip.source.kind === "asset" ? s.library.assets.find((a) => a.id === clip.source.id) : undefined,
  );
  const toPx = (frames: number) => (frames / RATE) * zoom;
  const pattern =
    clip.source.kind === "pattern" ? song.patterns.find((p) => p.id === clip.source.id) : undefined;
  const asset = found && !found.missing ? found : undefined;
  const name =
    clip.source.kind === "pattern" ? (pattern?.name ?? "Missing pattern") : (found?.name ?? "Missing sound");
  const shown = ghost ?? clip;
  const lane = ghost ? song.tracks.findIndex((t) => t.id === ghost.trackId) : row;
  const dy = (lane - row) * ROW;
  const whole = asset !== undefined && toPx(asset.frames) <= WHOLE;

  const nudge = (way: number) => {
    const { snap } = useMusic.getState();
    const size = Math.max(snapFrames(song, snap), RATE / 100);
    void edit((s) => {
      const now = findClip(s, clip.id);
      if (!now) return s;
      return placeClip(s, now.track.id, { ...now.clip, start: Math.round(now.clip.start + way * size) });
    }, "nudge");
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: a button would swallow Space, which plays
    <div
      role="button"
      tabIndex={0}
      aria-label={`Clip ${name} on ${track.name}`}
      aria-pressed={selected}
      data-clip={clip.id}
      title="Double-click to edit its sound. Drag to move or trim. Hold Shift to ignore snap, Escape to cancel."
      className={`absolute top-1 cursor-grab touch-none overflow-hidden rounded-lg px-2 py-1 ${selected ? "outline-2 outline-text" : ""} ${ghost ? "shadow-lg" : ""} ${ghost && !ghost.free ? "opacity-60 outline-warning! outline-dashed" : ""}`}
      style={{
        left: toPx(shown.start),
        width: Math.max(6, toPx(shown.length)),
        height: ROW - 8,
        background: `color-mix(in srgb, ${track.color} 24%, var(--color-bg))`,
        transform: dy ? `translateY(${dy}px)` : undefined,
        zIndex: ghost ? 2 : undefined,
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
        dragClip(e, clip.id);
      }}
      onFocus={() => set({ clipId: clip.id, trackId: track.id })}
      onDoubleClick={() => void openClip(clip.id)}
      onContextMenu={(e) => {
        const now = useMusic.getState().song;
        if (!now) return;
        set({ clipId: clip.id, trackId: track.id });
        openMenu(e, `Clip ${name}`, clipMenu(now, clip.id));
      }}
      onKeyDown={(e) => {
        if (e.key === "Delete" || e.key === "Backspace") void remove();
        else if (e.ctrlKey && e.key.toLowerCase() === "d") void duplicate();
        else if (e.key === "ArrowLeft") nudge(-1);
        else if (e.key === "ArrowRight") nudge(1);
        else if (e.key === "Enter") void openClip(clip.id);
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {pattern && (
        <Notes
          pattern={pattern}
          beatsPerBar={song.beatsPerBar}
          color={track.color}
          left={-toPx(shown.sourceIn)}
          width={toPx(patternFrames(pattern, song))}
        />
      )}
      {asset && (
        <span
          className="pointer-events-none absolute bottom-1 h-9"
          style={
            whole
              ? { left: -toPx(shown.sourceIn), width: toPx(asset.frames) }
              : // Too long to draw whole: what the clip held before this drag.
                { left: toPx(clip.sourceIn - shown.sourceIn), width: toPx(clip.length) }
          }
        >
          <Waveform
            target={{ kind: "asset", id: asset.id }}
            revision={`${asset.revision}:${JSON.stringify(asset.edits)}`}
            view={
              whole
                ? { start: 0, end: asset.frames }
                : { start: clip.sourceIn, end: Math.min(asset.frames, clip.sourceIn + clip.length) }
            }
            label=""
            color={track.color}
            className="h-full w-full"
          />
        </span>
      )}
      <span className="relative block truncate">
        {name}
        {ghost && (
          <span className="ml-2 text-text-muted">
            {ghost.free ? barAndBeat(song, ghost.start) : "occupied"}
          </span>
        )}
      </span>
      {(["start", "end"] as const).map((edge) => (
        <span
          key={edge}
          aria-hidden
          data-testid={`trim-${edge}`}
          className={`absolute inset-y-0 w-1.5 cursor-ew-resize hover:bg-text-muted ${edge === "start" ? "left-0" : "right-0"}`}
          onPointerDown={(e) => {
            e.stopPropagation();
            dragClip(e, clip.id, edge);
          }}
        />
      ))}
    </div>
  );
}, same);

/** A clip is drawn again only when something it shows has changed. */
function same(
  before: { track: Track; clip: SongClip; row: number; song: Song; zoom: number },
  after: typeof before,
) {
  return (
    before.clip === after.clip &&
    before.row === after.row &&
    before.zoom === after.zoom &&
    before.track.name === after.track.name &&
    before.track.color === after.track.color &&
    before.song.tempo === after.song.tempo &&
    before.song.beatsPerBar === after.song.beatsPerBar &&
    before.song.patterns === after.song.patterns &&
    before.song.tracks.length === after.song.tracks.length
  );
}

export const Timeline = memo(function Timeline({ song }: { song: Song }) {
  const zoom = useMusic((m) => m.zoom);
  const trackId = useMusic((m) => m.trackId);
  const cursor = useMusic((m) => m.cursor);
  const carrying = useCarry((c) => c.carried !== null);
  const { set } = useMusic.getState();
  const toPx = (frames: number) => (frames / RATE) * zoom;
  const beat = framesPerStep(song.tempo) * 4;
  const bar = beat * song.beatsPerBar;
  // Room to work past the last clip.
  const width = Math.ceil(toPx(Math.max(songFrames(song), song.loopRegion?.[1] ?? 0) + bar * 4));
  const length = Math.max(width, 1200);
  const view = useRef<HTMLDivElement>(null);
  // Bring the playhead into view when it is put somewhere else.
  useEffect(() => {
    const element = view.current;
    if (!element) return;
    const at = (cursor / RATE) * useMusic.getState().zoom;
    const headers = element.querySelector("[data-headers]")?.clientWidth ?? 0;
    const seen = element.clientWidth - headers;
    if (at < element.scrollLeft || at > element.scrollLeft + seen) element.scrollLeft = at;
  }, [cursor]);
  const grid = `repeating-linear-gradient(90deg, var(--color-border) 0 1px, transparent 1px ${toPx(bar)}px)`;
  return (
    <div ref={view} data-timeline className="min-h-0 flex-1 overflow-auto pl-2">
      <div className="w-max min-w-full">
        <div className="sticky top-0 z-10 flex">
          <div data-headers className={`${HEADER} sticky left-0 z-10 h-7`} />
          <Ruler song={song} width={length} toPx={toPx} />
        </div>
        {song.tracks.map((track, row) => (
          <div key={track.id} className="flex">
            <div className="sticky left-0 z-[5]">
              <TrackHeader track={track} selected={trackId === track.id} />
            </div>
            {/* biome-ignore lint/a11y/noStaticElementInteractions: a click on empty lane only clears the selection */}
            {/* biome-ignore lint/a11y/useKeyWithClickEvents: the track header does the same */}
            <div
              data-testid={`lane-${track.name}`}
              data-lane={track.id}
              className="relative border-b border-border bg-canvas"
              style={{ width: length, height: ROW, backgroundImage: grid }}
              onClick={(e) => e.target === e.currentTarget && set({ trackId: track.id, clipId: null })}
              onContextMenu={(e) => {
                set({ trackId: track.id, clipId: null });
                const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
                const at = snapTo(song, useMusic.getState().snap, Math.max(0, (x / zoom) * RATE));
                openMenu(e, `Track ${track.name}`, timeMenu(song, at));
              }}
            >
              {track.clips.map((clip) => (
                <Clip key={clip.id} song={song} track={track} clip={clip} row={row} zoom={zoom} />
              ))}
              <Arriving trackId={track.id} toPx={toPx} />
              <Playhead toPx={toPx} />
            </div>
          </div>
        ))}
        {carrying && (
          <div className="flex">
            {/* The label takes a drop too: it starts at the beginning. */}
            <div
              data-lane="empty"
              className={`${HEADER} sticky left-0 z-[5] flex items-center px-2.5 text-text-muted`}
              style={{ height: ROW }}
            >
              New track
            </div>
            <div
              data-testid="lane-new"
              data-lane="new"
              className="relative border-b border-dashed border-border"
              style={{ width: length, height: ROW }}
            >
              <Arriving trackId={null} toPx={toPx} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
});
