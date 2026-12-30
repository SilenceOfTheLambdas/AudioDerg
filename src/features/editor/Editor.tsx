import { ArrowLeftRight, Maximize, Play, Scissors, ZoomIn, ZoomOut } from "lucide-react";
import { useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { inputClass } from "../../design-system/Field.tsx";
import { Waveform } from "../../design-system/Waveform.tsx";
import type { FadeCurve } from "../../generated/FadeCurve.ts";
import { RATE, seconds } from "../../lib/format.ts";
import { useStore } from "../../lib/store.ts";
import { useLibrary } from "../library/store.ts";
import { usePlayhead } from "../sfx/SoundStudio.tsx";
import { loopOf, playAsset, useEditor } from "./store.ts";

function Amount(props: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <input
      type="number"
      aria-label={props.label}
      title={props.label}
      value={props.value}
      onChange={(e) => props.onChange(Number(e.target.value))}
      className={`h-7 w-18! font-mono ${inputClass}`}
    />
  );
}

export function Editor() {
  const { assetId, cursor, selection, view, select, zoom, scroll, apply, setLoop, split } = useEditor();
  const asset = useLibrary((s) => s.library.assets.find((a) => a.id === assetId));
  const playhead = usePlayhead(`asset:${assetId}`);
  const [gain, setGain] = useState(-3);
  const [peak, setPeak] = useState(-1);
  const [fadeMs, setFadeMs] = useState(50);
  const [curve, setCurve] = useState<FadeCurve>("equalPower");

  if (!asset || asset.missing) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-text-muted">
        <p>
          {asset
            ? "This asset's file is missing. Relink it from the inspector."
            : "Choose a sound in the library to edit it."}
        </p>
        <Button onClick={() => useStore.getState().show("Asset Library")}>Open the library</Button>
      </div>
    );
  }
  const shown = view ?? { start: 0, end: asset.frames };
  const loop = loopOf(asset);
  const typed = Math.round((fadeMs / 1000) * RATE);
  const description = selection
    ? `Selection ${seconds(selection.start)} to ${seconds(selection.end)}`
    : `Cursor at ${seconds(cursor)}`;

  const move = (to: number, extend: boolean) => {
    const target = Math.max(0, Math.min(asset.frames, to));
    if (!extend) return select({ start: target, end: target });
    const anchor = selection ? (cursor === selection.start ? selection.end : selection.start) : cursor;
    select({ start: Math.min(anchor, target), end: Math.max(anchor, target) });
    useEditor.setState({ cursor: target });
  };

  return (
    <div className="flex h-full flex-col gap-2 p-3">
      <div role="toolbar" aria-label="Edit" className="flex flex-wrap items-center gap-2">
        <Button
          aria-label="Play selection or from cursor"
          onClick={() => void playAsset(asset, cursor, selection)}
        >
          <Play size={14} />
        </Button>
        <Button disabled={!selection} onClick={() => selection && void apply({ op: "trim", ...selection })}>
          Trim to selection
        </Button>
        <Button
          title="Make two new assets, one each side of the cursor (S)"
          disabled={cursor <= 0 || cursor >= asset.frames}
          onClick={() => void split()}
        >
          <Scissors size={14} /> Split
        </Button>
        <span className="flex items-center gap-1">
          <Amount label="Gain in dB" value={gain} onChange={setGain} />
          <Button onClick={() => void apply({ op: "gain", db: gain })}>Gain</Button>
        </span>
        <span className="flex items-center gap-1">
          {!selection && <Amount label="Fade length in milliseconds" value={fadeMs} onChange={setFadeMs} />}
          <select
            aria-label="Fade curve"
            value={curve}
            onChange={(e) => setCurve(e.target.value as FadeCurve)}
            className="h-7 rounded-md border border-control-border bg-bg px-1"
          >
            <option value="equalPower">Equal power</option>
            <option value="linear">Linear</option>
          </select>
          <Button
            title={selection ? "Fade in up to the end of the selection" : "Fade in from the start"}
            onClick={() => void apply({ op: "fadeIn", frames: selection?.end ?? typed, curve })}
          >
            Fade in
          </Button>
          <Button
            title={selection ? "Fade out from the start of the selection" : "Fade out to the end"}
            onClick={() =>
              void apply({ op: "fadeOut", frames: selection ? asset.frames - selection.start : typed, curve })
            }
          >
            Fade out
          </Button>
        </span>
        <Button onClick={() => void apply({ op: "reverse" })}>
          <ArrowLeftRight size={14} /> Reverse
        </Button>
        <span className="flex items-center gap-1">
          <Amount label="Peak target in dBFS" value={peak} onChange={setPeak} />
          <Button onClick={() => void apply({ op: "normalize", peakDb: peak })}>Normalise</Button>
        </span>
        <Button
          disabled={!selection}
          onClick={() => selection && void setLoop([selection.start, selection.end])}
        >
          Set loop
        </Button>
        <Button disabled={!loop} onClick={() => void setLoop(null)}>
          Clear loop
        </Button>
        <div className="flex-1" />
        <Button variant="ghost" aria-label="Zoom in" onClick={() => zoom(0.5)}>
          <ZoomIn size={15} />
        </Button>
        <Button variant="ghost" aria-label="Zoom out" onClick={() => zoom(2)}>
          <ZoomOut size={15} />
        </Button>
        <Button
          variant="ghost"
          aria-label="Show whole sound"
          disabled={!view}
          onClick={() => useEditor.setState({ view: null })}
        >
          <Maximize size={15} />
        </Button>
      </div>
      <div className="flex justify-between font-mono text-text-muted">
        <span>{seconds(shown.start)}</span>
        <span>{seconds(shown.end)}</span>
      </div>
      <div
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the waveform is operated by keyboard
        tabIndex={0}
        role="application"
        aria-label="Waveform. Arrows move the cursor, with Shift they select."
        className="min-h-40 flex-1 rounded-md border border-border bg-panel"
        onKeyDown={(e) => {
          const nudge = Math.max(1, Math.round((shown.end - shown.start) / 100));
          if (e.key === "ArrowLeft") move(cursor - nudge, e.shiftKey);
          else if (e.key === "ArrowRight") move(cursor + nudge, e.shiftKey);
          else if (e.key === "Home") move(0, e.shiftKey);
          else if (e.key === "End") move(asset.frames, e.shiftKey);
          else if (e.key === "+" || e.key === "=") zoom(0.5);
          else if (e.key === "-") zoom(2);
          else return;
          e.preventDefault();
        }}
        onWheel={(e) => {
          if (e.ctrlKey) {
            const box = e.currentTarget.getBoundingClientRect();
            const around = shown.start + ((e.clientX - box.left) / box.width) * (shown.end - shown.start);
            zoom(e.deltaY < 0 ? 0.8 : 1.25, around);
          } else scroll(shown.start + Math.sign(e.deltaY || e.deltaX) * (shown.end - shown.start) * 0.1);
        }}
      >
        <Waveform
          target={{ kind: "asset", id: asset.id }}
          revision={JSON.stringify(asset.edits)}
          view={shown}
          selection={selection}
          loop={loop ? { start: loop[0], end: loop[1] } : null}
          cursor={cursor}
          playhead={playhead}
          onSelect={select}
          label={`${asset.name}. ${description}`}
          className="size-full touch-none"
        />
      </div>
      {view && (
        <input
          type="range"
          aria-label="Scroll"
          min={0}
          max={asset.frames - (view.end - view.start)}
          value={view.start}
          onChange={(e) => scroll(Number(e.target.value))}
          className="accent-accent-sfx"
        />
      )}
      <p aria-live="polite" className="text-text-muted">
        {description}
        {loop && `. Loop ${seconds(loop[0])} to ${seconds(loop[1])}`}
      </p>
    </div>
  );
}
