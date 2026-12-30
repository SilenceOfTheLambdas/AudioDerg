import type { KeyboardEvent, PointerEvent } from "react";
import type { SceneLayer } from "../../generated/SceneLayer.ts";

type Props = {
  layer: SceneLayer;
  onChange: (at: { x: number; y: number }) => void;
};

const within = (v: number) => Math.min(1, Math.max(0, Math.round(v * 100) / 100));
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowDown: [0, -1],
  ArrowUp: [0, 1],
};
/** Where each corner's name sits: dark and still first, as in the layer. */
const CORNERS = ["bottom-2 left-3", "right-3 bottom-2", "top-2 left-3", "top-2 right-3"];

/** A square from dark to bright and still to moving, with a sound in each corner. */
export function SoundPad({ layer, onChange }: Props) {
  const move = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    if (!box.width || !box.height) return;
    onChange({
      x: within((event.clientX - box.left) / box.width),
      y: within(1 - (event.clientY - box.top) / box.height),
    });
  };
  const key = (event: KeyboardEvent) => {
    const arrow = ARROWS[event.key];
    if (!arrow) return;
    event.preventDefault();
    const by = event.shiftKey ? 0.2 : 0.05;
    onChange({ x: within(layer.x + arrow[0] * by), y: within(layer.y + arrow[1] * by) });
  };
  return (
    <div
      role="application"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the arrow keys move the dot
      tabIndex={0}
      aria-label="Sound pad"
      aria-description={`Brightness ${Math.round(layer.x * 100)}%, movement ${Math.round(layer.y * 100)}%. Arrow keys move the dot.`}
      className="dots relative aspect-square w-full cursor-crosshair touch-none select-none rounded-2xl"
      onKeyDown={key}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        event.currentTarget.focus();
        move(event);
      }}
      onPointerMove={(event) => event.buttons & 1 && move(event)}
    >
      {layer.corners.map((name, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the four corners never move
        <span key={i} className={`pointer-events-none absolute text-text-muted ${CORNERS[i]}`}>
          {name}
        </span>
      ))}
      <span
        aria-hidden
        className="pointer-events-none absolute size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-text bg-accent shadow-lg shadow-black/60"
        style={{ left: `${layer.x * 100}%`, top: `${(1 - layer.y) * 100}%` }}
      />
    </div>
  );
}
