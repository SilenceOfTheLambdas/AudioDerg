import { Pause, Play, Repeat, Square, Volume2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "../design-system/Button.tsx";
import { Range } from "../design-system/Range.tsx";
import { useEditor } from "../features/editor/store.ts";
import { useLibrary } from "../features/library/store.ts";
import { songFrames } from "../features/music/edit.ts";
import { useMusic } from "../features/music/store.ts";
import { useSfx } from "../features/sfx/store.ts";
import { useFamily } from "../features/synth/family.ts";
import { useSynth } from "../features/synth/store.ts";
import { timecode } from "../lib/format.ts";
import { useStore } from "../lib/store.ts";
import { useTransport } from "../lib/transport.ts";
import { current, playingName, togglePlay } from "./playback.ts";

function Volume() {
  const { app, changeSettings } = useStore();
  const saved = Math.round((app?.settings.volume ?? 0) * 100);
  const [level, setLevel] = useState(saved);
  useEffect(() => setLevel(saved), [saved]);
  // Stored on release, not for every step of a drag.
  const commit = () => {
    if (level !== saved) void changeSettings({ volume: level / 100 });
  };
  return (
    <div className="flex items-center justify-end gap-2">
      <Volume2 size={15} className="text-text-muted" aria-hidden />
      <Range
        aria-label="Output volume"
        min={0}
        max={100}
        value={level}
        onChange={(e) => setLevel(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
        className="w-28"
      />
      <span className="w-10 text-right text-text-muted">{level}%</span>
    </div>
  );
}

export function Transport() {
  const { state, loaded, pause, stop, toggleLoop } = useTransport();
  const { status, looping, positionSecs, error } = state;
  // Re-render when what Play refers to may have changed.
  useStore((s) => s.workspace);
  useSfx((s) => s.generation);
  useLibrary((s) => `${s.selectedId} ${s.library.assets.length}`);
  useEditor((s) => s.assetId);
  useMusic((s) => `${s.view} ${s.patternId} ${s.song?.patterns.length} ${s.song && songFrames(s.song) > 0}`);
  useSfx((s) => s.designing);
  useFamily((s) => s.preview);
  useSynth((s) => s.scene !== null);
  const empty = current() === null;
  const playing = status === "playing";
  const why = empty ? "Nothing to play yet" : undefined;
  const name = status === "stopped" ? null : playingName(loaded);
  return (
    <footer className="grid h-18 shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-4 px-4">
      <div className="min-w-0">
        {error ? (
          <p role="alert" className="truncate text-danger" title={error}>
            {error}
          </p>
        ) : (
          name && (
            <p data-testid="now-playing" className="truncate text-text-muted" title={name}>
              {playing ? "Playing" : "Paused"} · {name}
            </p>
          )
        )}
      </div>
      <div className="flex items-center gap-2 rounded-2xl bg-elevated p-2 pr-4 shadow-xl shadow-black/50">
        <Button
          variant="primary"
          aria-label={playing ? "Pause" : "Play"}
          title={why ?? `${playing ? "Pause" : "Play"} (Space)`}
          disabled={status === "stopped" && empty}
          className="size-10 px-0"
          onClick={() => void (playing ? pause() : togglePlay())}
        >
          {playing ? (
            <Pause size={16} className="fill-current" />
          ) : (
            <Play size={16} className="translate-x-px fill-current" />
          )}
        </Button>
        <Button
          variant="ghost"
          aria-label="Stop"
          title={why ?? "Stop (Shift+Space)"}
          disabled={status === "stopped"}
          onClick={() => void stop()}
        >
          <Square size={14} className="fill-current" />
        </Button>
        <Button
          variant="ghost"
          aria-label="Loop"
          aria-pressed={looping}
          title="Loop (L)"
          onClick={() => void toggleLoop()}
        >
          <Repeat size={15} />
        </Button>
        <span data-testid="position" className="ml-1 text-base">
          {timecode(positionSecs)}
        </span>
      </div>
      <Volume />
    </footer>
  );
}
