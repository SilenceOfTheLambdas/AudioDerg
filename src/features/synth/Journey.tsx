import { type KeyboardEvent, type PointerEvent, useRef } from "react";
import { Waveform } from "../../design-system/Waveform.tsx";
import type { Scene } from "../../generated/Scene.ts";
import { useSize } from "../../lib/useSize.ts";
import { usePlayhead } from "../sfx/SoundStudio.tsx";
import { sceneTarget, useSynth } from "./store.ts";

type Point = [number, number];

const MAX_POINTS = 32;
const within = (v: number) => Math.min(1, Math.max(0, Math.round(v * 1000) / 1000));

export const framesPerBar = (scene: Scene) => (48_000 * 240) / scene.tempo;

/** The line, the piece drawn behind it and where each layer comes in. */
export function Journey({ scene }: { scene: Scene }) {
  const { edit, shown, renders } = useSynth();
  const box = useRef<HTMLDivElement>(null);
  const { width, height } = useSize(box);
  const playhead = usePlayhead("scene");
  /** The point being dragged, and a number that keeps one drag one undo step. */
  const drag = useRef<number | null>(null);
  const drags = useRef(0);
  const points = scene.journey as Point[];
  const length = scene.bars * framesPerBar(scene);
  // Room for the handles at the edges.
  const pad = 8;
  const x = (t: number) => pad + t * Math.max(0, width - 2 * pad);
  const y = (v: number) => pad + (1 - v) * Math.max(0, height - 2 * pad);

  const at = (event: { clientX: number; clientY: number }): Point => {
    const rect = box.current?.getBoundingClientRect();
    if (!rect?.width) return [0, 0];
    return [
      within((event.clientX - rect.left - pad) / (rect.width - 2 * pad)),
      within(1 - (event.clientY - rect.top - pad) / (rect.height - 2 * pad)),
    ];
  };
  const change = (journey: Point[], tag = "") => void edit((s) => ({ ...s, journey }), tag);
  /** A point stays between its neighbours. */
  const move = (index: number, [t, v]: Point, tag: string) => {
    const from = points[index - 1]?.[0] ?? 0;
    const to = points[index + 1]?.[0] ?? 1;
    change(
      points.map((p, i) => (i === index ? [Math.min(to, Math.max(from, t)), v] : p)),
      tag,
    );
  };
  const remove = (index: number) => {
    if (points.length > 1) change(points.filter((_, i) => i !== index));
  };
  const add = (point: Point) => {
    if (points.length >= MAX_POINTS) return;
    change([...points, point].sort((a, b) => a[0] - b[0]));
  };

  const key = (index: number) => (event: KeyboardEvent) => {
    const [t, v] = points[index] as Point;
    const by = event.shiftKey ? 0.1 : 0.02;
    const arrows: Record<string, Point> = {
      ArrowLeft: [t - by, v],
      ArrowRight: [t + by, v],
      ArrowUp: [t, v + by],
      ArrowDown: [t, v - by],
    };
    const next = arrows[event.key];
    if (next) move(index, [within(next[0]), within(next[1])], `key-${index}`);
    else if (event.key === "Delete" || event.key === "Backspace") remove(index);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  const line = points.length
    ? [
        `M${x(0)} ${y((points[0] as Point)[1])}`,
        ...points.map(([t, v]) => `L${x(t)} ${y(v)}`),
        `L${x(1)} ${y((points.at(-1) as Point)[1])}`,
      ].join("")
    : "";

  return (
    <div ref={box} className="dots relative min-h-32 flex-1 overflow-hidden rounded-2xl">
      {shown && (
        <div className="pointer-events-none absolute inset-y-0 left-2 right-2 opacity-35">
          <Waveform
            target={sceneTarget(shown)}
            revision={String(renders)}
            view={{ start: 0, end: Math.round(shown.bars * framesPerBar(shown)) }}
            label="Waveform of the soundscape"
            className="h-full w-full"
          />
        </div>
      )}
      <svg
        width={width}
        height={height}
        role="application"
        aria-label="Journey curve"
        aria-description="Higher is brighter, fuller and wetter. Click to add a point, double-click a point to remove it."
        className="absolute inset-0 touch-none select-none"
        onPointerDown={(event: PointerEvent) => {
          if (event.target === event.currentTarget) add(at(event));
        }}
        onPointerMove={(event) => {
          if (drag.current !== null) move(drag.current, at(event), `drag-${drags.current}`);
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
      >
        {scene.layers
          .filter((l) => l.on && l.joins > 0)
          .map((l) => (
            <g key={l.role} className="pointer-events-none">
              <line
                x1={0}
                x2={width}
                y1={y(l.joins)}
                y2={y(l.joins)}
                className="stroke-border"
                strokeDasharray="3 5"
              />
              <text
                x={width - pad}
                y={y(l.joins) - 3}
                textAnchor="end"
                className="fill-text-muted text-[0.7rem]"
              >
                {l.role} joins
              </text>
            </g>
          ))}
        <path d={line} fill="none" stroke="var(--accent)" strokeWidth={2.5} className="pointer-events-none" />
        {points.map(([t, v], i) => (
          <circle
            // biome-ignore lint/suspicious/noArrayIndexKey: points keep their order
            key={i}
            cx={x(t)}
            cy={y(v)}
            r={6}
            tabIndex={0}
            role="slider"
            aria-label={`Journey point ${i + 1}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(v * 100)}
            aria-valuetext={`${Math.round(v * 100)}% at ${Math.round(t * 100)}% of the piece`}
            className="cursor-grab fill-text stroke-accent"
            strokeWidth={2}
            onKeyDown={key(i)}
            onDoubleClick={() => remove(i)}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              drag.current = i;
              drags.current += 1;
            }}
          />
        ))}
        {playhead !== null && (
          <line
            x1={x(Math.min(1, playhead / length))}
            x2={x(Math.min(1, playhead / length))}
            y1={0}
            y2={height}
            className="pointer-events-none stroke-text"
          />
        )}
      </svg>
    </div>
  );
}
