import { Trash2 } from "lucide-react";
import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Range } from "../../design-system/Range.tsx";
import { Waveform } from "../../design-system/Waveform.tsx";
import type { Pattern } from "../../generated/Pattern.ts";
import type { Song } from "../../generated/Song.ts";
import type { SongClip } from "../../generated/SongClip.ts";
import type { Track } from "../../generated/Track.ts";
import { RATE } from "../../lib/format.ts";
import { useLibrary } from "../library/store.ts";
import { usePlayhead } from "../sfx/SoundStudio.tsx";
import {
  changeTrack,
  findClip,
  framesPerStep,
  newId,
  patternFrames,
  patternSteps,
  placeClip,
  snapFrames,
  snapTo,
  songFrames,
  trimClip,
} from "./edit.ts";
import { useMusic } from "./store.ts";

const HEADER = "w-56 shrink-0 bg-bg";
const ROW = 72;

/** Follow the pointer until it is released. */
function drag(event: ReactPointerEvent, move: (dx: number, dy: number) => void, done: () => void) {
  const { clientX, clientY } = event;
  const onMove = (e: PointerEvent) => move(e.clientX - clientX, e.clientY - clientY);
  const onUp = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    done();
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
}

function Ruler({ song, width, toPx }: { song: Song; width: number; toPx: (frames: number) => number }) {
  const { zoom, snap, set, edit, seek, cursor } = useMusic();
  const playhead = usePlayhead("song");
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
    drag(
      event,
      (dx) => {
        if (Math.abs(dx) < 4) return;
        const a = snapTo(song, snap, origin);
        const b = snapTo(song, snap, origin + toFrames(dx));
        chosen = a === b ? null : [Math.min(a, b), Math.max(a, b)];
        setRegion(chosen);
      },
      () => {
        setRegion(null);
        if (chosen) void edit((s) => ({ ...s, loopRegion: chosen }));
        else void seek(snapTo(song, snap, origin));
      },
    );
  };

  const scrub = (event: ReactPointerEvent) => {
    event.stopPropagation();
    const from = cursor;
    let to = from;
    drag(
      event,
      (dx) => {
        to = Math.max(0, snapTo(song, snap, from + toFrames(dx)));
        set({ cursor: to });
      },
      () => void seek(to),
    );
  };

  return (
    <div
      data-testid="ruler"
      className="relative h-7 cursor-text bg-bg"
      style={{ width }}
      onPointerDown={pointerDown}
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
      <button
        type="button"
        aria-label="Playhead"
        title="Drag to scrub. Arrow keys move by the snap size."
        className="absolute top-0 -ml-1.5 h-full w-3 cursor-ew-resize rounded-full bg-text"
        style={{ left: toPx(playhead ?? cursor) }}
        onPointerDown={scrub}
        onKeyDown={(e) => {
          const way = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
          if (!way) return;
          e.preventDefault();
          void seek(snapTo(song, snap, cursor + way * Math.max(snapFrames(song, snap), RATE / 10)));
        }}
      />
    </div>
  );
}

function TrackHeader({ track, selected }: { track: Track; selected: boolean }) {
  const { edit, set } = useMusic();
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
}

/** The notes of a pattern, small: pitch upwards, time across. */
function Notes(props: { pattern: Pattern; song: Song; color: string; left: number; width: number }) {
  const { pattern, song } = props;
  const steps = patternSteps(pattern, song.beatsPerBar);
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
}

function Clip({
  song,
  track,
  clip,
  toPx,
}: {
  song: Song;
  track: Track;
  clip: SongClip;
  toPx: (frames: number) => number;
}) {
  const { clipId, snap, zoom, set, edit, duplicate, remove } = useMusic();
  const assets = useLibrary((s) => s.library.assets);
  const [preview, setPreview] = useState<{ song: Song; trackId: string } | null>(null);
  const pattern =
    clip.source.kind === "pattern" ? song.patterns.find((p) => p.id === clip.source.id) : undefined;
  const asset = clip.source.kind === "asset" && assets.find((a) => a.id === clip.source.id && !a.missing);
  const name =
    clip.source.kind === "pattern"
      ? (pattern?.name ?? "Missing pattern")
      : (assets.find((a) => a.id === clip.source.id)?.name ?? "Missing sound");
  const selected = clipId === clip.id;
  const moved = preview && findClip(preview.song, clip.id);
  const shown = moved?.clip ?? clip;
  const dy = preview
    ? (preview.song.tracks.findIndex((t) => t.id === preview.trackId) -
        preview.song.tracks.findIndex((t) => t.id === track.id)) *
      ROW
    : 0;

  const pointerDown = (event: ReactPointerEvent, edge?: "start" | "end") => {
    event.stopPropagation();
    set({ clipId: clip.id, trackId: track.id });
    const row = song.tracks.findIndex((t) => t.id === track.id);
    let result: { song: Song; trackId: string } | null = null;
    drag(
      event,
      (dx, offset) => {
        if (Math.abs(dx) < 3 && Math.abs(offset) < 8) return;
        const delta = (dx / zoom) * RATE;
        if (edge) {
          const from = edge === "start" ? clip.start : clip.start + clip.length;
          const next = trimClip(song, clip.id, edge, snapTo(song, snap, from + delta));
          if (next !== song) result = { song: next, trackId: track.id };
        } else {
          const target = song.tracks[row + Math.round(offset / ROW)] ?? track;
          const start = snapTo(song, snap, clip.start + delta);
          const next = placeClip(song, target.id, { ...clip, start });
          // Over another clip: stay at the last place that was free.
          if (next !== song) result = { song: next, trackId: target.id };
        }
        setPreview(result);
      },
      () => {
        setPreview(null);
        const done = result;
        if (done) void edit(() => done.song);
      },
    );
  };

  const nudge = (way: number) => {
    const size = Math.max(snapFrames(song, snap), RATE / 100);
    void edit(
      (s) => placeClip(s, track.id, { ...clip, start: Math.round(clip.start + way * size) }),
      "nudge",
    );
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: a button would swallow Space, which plays
    <div
      role="button"
      tabIndex={0}
      aria-label={`Clip ${name} on ${track.name}`}
      aria-pressed={selected}
      className={`absolute top-1 cursor-grab overflow-hidden rounded-lg px-2 py-1 ${selected ? "outline-2 outline-text" : ""}`}
      style={{
        left: toPx(shown.start),
        width: Math.max(6, toPx(shown.length)),
        height: ROW - 8,
        background: `color-mix(in srgb, ${track.color} 24%, var(--color-bg))`,
        transform: dy ? `translateY(${dy}px)` : undefined,
        zIndex: preview ? 2 : undefined,
      }}
      onPointerDown={(e) => pointerDown(e)}
      onFocus={() => set({ clipId: clip.id, trackId: track.id })}
      onKeyDown={(e) => {
        if (e.key === "Delete" || e.key === "Backspace") void remove();
        else if (e.ctrlKey && e.key.toLowerCase() === "d") void duplicate();
        else if (e.key === "ArrowLeft") nudge(-1);
        else if (e.key === "ArrowRight") nudge(1);
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {pattern && (
        <Notes
          pattern={pattern}
          song={song}
          color={track.color}
          left={-toPx(shown.sourceIn)}
          width={toPx(patternFrames(pattern, song))}
        />
      )}
      {asset && (
        <Waveform
          target={{ kind: "asset", id: asset.id }}
          revision={JSON.stringify(asset.edits)}
          view={{ start: shown.sourceIn, end: Math.min(asset.frames, shown.sourceIn + shown.length) }}
          label=""
          color={track.color}
          className="pointer-events-none absolute inset-x-0 bottom-1 h-9 w-full"
        />
      )}
      <span className="relative block truncate">{name}</span>
      {(["start", "end"] as const).map((edge) => (
        <span
          key={edge}
          aria-hidden
          data-testid={`trim-${edge}`}
          className={`absolute inset-y-0 w-1.5 cursor-ew-resize hover:bg-text-muted ${edge === "start" ? "left-0" : "right-0"}`}
          onPointerDown={(e) => pointerDown(e, edge)}
        />
      ))}
    </div>
  );
}

export function Timeline({ song }: { song: Song }) {
  const { zoom, trackId, cursor, set } = useMusic();
  const playhead = usePlayhead("song");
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
    <div ref={view} className="min-h-0 flex-1 overflow-auto pl-2">
      <div className="w-max min-w-full">
        <div className="sticky top-0 z-10 flex">
          <div data-headers className={`${HEADER} sticky left-0 z-10 h-7`} />
          <Ruler song={song} width={length} toPx={toPx} />
        </div>
        {song.tracks.map((track) => (
          <div key={track.id} className="flex">
            <div className="sticky left-0 z-[5]">
              <TrackHeader track={track} selected={trackId === track.id} />
            </div>
            {/* biome-ignore lint/a11y/noStaticElementInteractions: a click on empty lane only clears the selection */}
            {/* biome-ignore lint/a11y/useKeyWithClickEvents: the track header does the same */}
            <div
              data-testid={`lane-${track.name}`}
              className="relative border-b border-border bg-canvas"
              style={{ width: length, height: ROW, backgroundImage: grid }}
              onClick={(e) => e.target === e.currentTarget && set({ trackId: track.id, clipId: null })}
            >
              {track.clips.map((clip) => (
                <Clip key={clip.id} song={song} track={track} clip={clip} toPx={toPx} />
              ))}
              <span
                aria-hidden
                className="pointer-events-none absolute inset-y-0 w-px bg-text"
                style={{ left: toPx(playhead ?? cursor) }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
