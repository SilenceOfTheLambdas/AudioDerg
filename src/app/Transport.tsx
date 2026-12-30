import { Pause, Play, Repeat, Square, Volume2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "../design-system/Button.tsx";
import { useEditor } from "../features/editor/store.ts";
import { useLibrary } from "../features/library/store.ts";
import { songFrames } from "../features/music/edit.ts";
import { useMusic } from "../features/music/store.ts";
import { useSfx } from "../features/sfx/store.ts";
import { timecode } from "../lib/format.ts";
import { useStore } from "../lib/store.ts";
import { useTransport } from "../lib/transport.ts";
import { current, togglePlay } from "./playback.ts";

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
    <div className="ml-auto flex items-center gap-2">
      <Volume2 size={15} className="text-text-muted" aria-hidden />
      <input
        type="range"
        aria-label="Output volume"
        min={0}
        max={100}
        value={level}
        onChange={(e) => setLevel(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
        className="w-28 accent-accent-sfx"
      />
      <span className="w-10 text-right font-mono text-text-muted">{level}%</span>
    </div>
  );
}

export function Transport() {
  const { state, pause, stop, toggleLoop } = useTransport();
  const { status, looping, positionSecs, error } = state;
  // Re-render when what Play refers to may have changed.
  useStore((s) => s.workspace);
  useSfx((s) => s.generation);
  useLibrary((s) => `${s.selectedId} ${s.library.assets.length}`);
  useEditor((s) => s.assetId);
  useMusic((s) => `${s.view} ${s.patternId} ${s.song?.patterns.length} ${s.song && songFrames(s.song) > 0}`);
  const empty = current() === null;
  const why = empty ? "Nothing to play yet" : undefined;
  return (
    <footer className="flex h-12 shrink-0 items-center gap-1 border-t border-border bg-panel px-3">
      <Button
        variant="ghost"
        aria-label="Play"
        title={why ?? "Play (Space)"}
        disabled={status !== "paused" && (empty || status === "playing")}
        onClick={() => void togglePlay()}
      >
        <Play size={15} />
      </Button>
      <Button
        variant="ghost"
        aria-label="Pause"
        title={why ?? "Pause (Space)"}
        disabled={status !== "playing"}
        onClick={() => void pause()}
      >
        <Pause size={15} />
      </Button>
      <Button
        variant="ghost"
        aria-label="Stop"
        title={why ?? "Stop (Shift+Space)"}
        disabled={status === "stopped"}
        onClick={() => void stop()}
      >
        <Square size={15} />
      </Button>
      <Button
        variant="ghost"
        aria-label="Loop"
        aria-pressed={looping}
        title="Loop (L)"
        className={looping ? "bg-elevated text-accent-sfx" : ""}
        onClick={() => void toggleLoop()}
      >
        <Repeat size={15} />
      </Button>
      <span data-testid="position" className="ml-3 font-mono text-text-muted">
        {timecode(positionSecs)}
      </span>
      {error && (
        <span role="alert" className="ml-3 min-w-0 truncate text-danger" title={error}>
          {error}
        </span>
      )}
      <Volume />
    </footer>
  );
}
