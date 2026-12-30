import { type PointerEvent, useEffect, useRef, useState } from "react";
import type { Peaks } from "../generated/Peaks.ts";
import type { PlayTarget } from "../generated/PlayTarget.ts";
import { ipc } from "../lib/ipc.ts";
import { targetKey } from "../lib/transport.ts";

type Range = { start: number; end: number };

type Props = {
  target: PlayTarget;
  /** Changes when the audio behind the target changes. */
  revision?: string;
  /** Frames shown; the whole sound if left out. */
  view?: Range;
  /** Every pixel, for editing; otherwise rounded-off bars. */
  exact?: boolean;
  /** Defaults to the studio's accent. */
  color?: string;
  className: string;
  label: string;
  selection?: Range | null;
  loop?: Range | null;
  cursor?: number | null;
  playhead?: number | null;
  /** A click gives an empty range; a drag gives the dragged one. */
  onSelect?: (range: Range) => void;
};

const colour = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name);
/** Device pixels from one bar to the next. */
const BAR = 4;

/** Draws min/max peaks computed by the Rust side. */
export function Waveform(props: Props) {
  const { target, revision, view, selection, loop, cursor, playhead, onSelect, exact, color } = props;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [peaks, setPeaks] = useState<Peaks | null>(null);
  const [visible, setVisible] = useState(false);
  const anchor = useRef<number | null>(null);

  useEffect(() => {
    const element = canvas.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const resize = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const ratio = window.devicePixelRatio || 1;
      const { width, height } = entry.contentRect;
      setSize({ width: Math.round(width * ratio), height: Math.round(height * ratio) });
    });
    // Long lists only ask for what has scrolled into view.
    const seen = new IntersectionObserver(([entry]) => entry?.isIntersecting && setVisible(true));
    resize.observe(element);
    seen.observe(element);
    return () => {
      resize.disconnect();
      seen.disconnect();
    };
  }, []);

  const key = targetKey(target);
  const start = view?.start ?? 0;
  const end = view?.end ?? null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for `target`
  useEffect(() => {
    const buckets = exact ? size.width : Math.floor(size.width / BAR);
    if (!visible || buckets === 0) return;
    let stale = false;
    ipc.waveform(target, start, end, buckets).then(
      (result) => !stale && setPeaks(result),
      // A missing file is already flagged on the asset itself.
      () => !stale && setPeaks(null),
    );
    return () => {
      stale = true;
    };
  }, [key, revision, start, end, size.width, visible, exact]);

  const from = start;
  const to = end ?? peaks?.frames ?? 0;

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return;
    const { width, height } = size;
    context.clearRect(0, 0, width, height);
    const x = (frame: number) => ((frame - from) / Math.max(1, to - from)) * width;
    const band = (range: Range, style: string, alpha: number) => {
      context.globalAlpha = alpha;
      context.fillStyle = style;
      context.fillRect(x(range.start), 0, Math.max(1, x(range.end) - x(range.start)), height);
      context.globalAlpha = 1;
    };
    if (loop) band(loop, colour("--color-warning"), 0.12);
    if (selection) band(selection, colour("--color-text"), 0.18);
    const channels = peaks?.channels ?? [];
    const lane = height / Math.max(1, channels.length);
    context.fillStyle = color ?? getComputedStyle(element).getPropertyValue("--accent");
    channels.forEach((pairs, channel) => {
      const middle = lane * (channel + 0.5);
      const step = width / (pairs.length / 2);
      for (let i = 0; i * 2 < pairs.length; i++) {
        const low = pairs[i * 2] ?? 0;
        const high = pairs[i * 2 + 1] ?? 0;
        const top = middle - high * lane * 0.48;
        context.fillRect(
          Math.round(i * step),
          top,
          exact ? Math.ceil(step) : BAR - 1.5,
          Math.max(1, (high - low) * lane * 0.48),
        );
      }
    });
    const line = (frame: number, style: string) => {
      context.fillStyle = style;
      context.fillRect(Math.round(x(frame)), 0, 1, height);
    };
    if (cursor != null) line(cursor, colour("--color-text-muted"));
    if (playhead != null) line(playhead, colour("--color-text"));
  }, [peaks, size, from, to, selection, loop, cursor, playhead, exact, color]);

  const frameAt = (event: PointerEvent) => {
    const box = canvas.current?.getBoundingClientRect();
    if (!box?.width) return from;
    const share = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    return Math.round(from + share * (to - from));
  };
  const drag = (event: PointerEvent) => {
    if (anchor.current === null) return;
    const now = frameAt(event);
    onSelect?.({ start: Math.min(anchor.current, now), end: Math.max(anchor.current, now) });
  };

  return (
    <canvas
      ref={canvas}
      width={size.width}
      height={size.height}
      role="img"
      aria-label={props.label}
      className={props.className}
      onPointerDown={
        onSelect &&
        ((event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          anchor.current = frameAt(event);
          drag(event);
        })
      }
      onPointerMove={onSelect && drag}
      onPointerUp={() => {
        anchor.current = null;
      }}
    />
  );
}
