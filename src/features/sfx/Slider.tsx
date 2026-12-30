import { type KeyboardEvent, type PointerEvent, useId, useRef, useState } from "react";
import { Range } from "../../design-system/Range.tsx";

type Props = {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  unit?: string;
  /** Spread the travel logarithmically, for ranges like 0.05 to 30. */
  log?: boolean;
  /** Fill from the middle, for values that go both ways. */
  centred?: boolean;
  onChange: (value: number) => void;
};

const TRAVEL = 1000;

/** The slider and the typed number behind both controls below. */
function useAmount({ value, min, max, step, defaultValue, log, onChange }: Props) {
  // What is being typed, until the field is left.
  const [draft, setDraft] = useState<string | null>(null);
  const clean = (v: number) => Number(Math.min(max, Math.max(min, Math.round(v / step) * step)).toFixed(4));
  const share = log ? Math.log(value / min) / Math.log(max / min) : (value - min) / (max - min);
  const setShare = (s: number) => {
    const at = Math.min(1, Math.max(0, s));
    onChange(clean(log ? min * (max / min) ** at : min + at * (max - min)));
  };
  return {
    share,
    setShare,
    slider: {
      min: 0,
      max: TRAVEL,
      value: share * TRAVEL,
      "aria-valuetext": String(value),
      onChange: (e: { target: { value: string } }) => setShare(Number(e.target.value) / TRAVEL),
      onKeyDown: (e: KeyboardEvent) => {
        const direction = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
        if (!direction) return;
        e.preventDefault();
        onChange(clean(value + direction * step * (e.shiftKey ? 10 : 1)));
      },
      onDoubleClick: () => onChange(defaultValue),
    },
    number: {
      inputMode: "decimal" as const,
      value: draft ?? String(value),
      onChange: (e: { target: { value: string } }) => {
        setDraft(e.target.value);
        const typed = Number(e.target.value);
        if (e.target.value.trim() !== "" && typed >= min && typed <= max) onChange(clean(typed));
      },
      onBlur: () => setDraft(null),
    },
  };
}

/** A slider with an editable number. Arrows step, Shift+arrows step ×10, double-click resets. */
export function Slider(props: Props) {
  const { label, unit, centred } = props;
  const id = useId();
  const { slider, number } = useAmount(props);
  return (
    <div className="grid grid-cols-[1fr_4.5rem_1.25rem] items-center gap-x-2">
      <label htmlFor={id} className="text-text-muted">
        {label}
      </label>
      <input id={id} {...number} className="control w-full text-right" />
      <span className="text-text-muted">{unit}</span>
      <Range aria-label={`${label} slider`} centred={centred} {...slider} className="col-span-3 w-full" />
    </div>
  );
}

const arc = (from: number, to: number) => {
  const point = (s: number) => {
    const angle = ((s * 270 + 135) * Math.PI) / 180;
    return `${(28 + 24 * Math.cos(angle)).toFixed(2)} ${(28 + 24 * Math.sin(angle)).toFixed(2)}`;
  };
  return `M${point(from)}A24 24 0 ${(to - from) * 270 > 180 ? 1 : 0} 1 ${point(to)}`;
};

/** The same as a dial: drag up or down, Shift for fine steps. */
export function Knob({ color = "var(--accent)", ...props }: Props & { color?: string }) {
  const { label, unit, centred } = props;
  const id = useId();
  const range = useRef<HTMLInputElement>(null);
  const grab = useRef<{ y: number; share: number } | null>(null);
  const { share, setShare, slider, number } = useAmount(props);
  const from = centred ? 0.5 : 0;
  const turn = (event: PointerEvent) => {
    if (!grab.current) return;
    // Taken a move at a time, so pressing Shift midway does not jump.
    const next = grab.current.share + (grab.current.y - event.clientY) / (event.shiftKey ? 1000 : 150);
    grab.current = { y: event.clientY, share: Math.min(1, Math.max(0, next)) };
    setShare(next);
  };
  return (
    <div className="flex w-20 flex-col items-center gap-0.5">
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the range input inside takes the keyboard */}
      <div
        className="relative cursor-ns-resize touch-none rounded-full has-focus-visible:outline-2 has-focus-visible:outline-accent"
        title="Drag up or down. Double-click resets."
        onPointerDown={(event) => {
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          range.current?.focus();
          grab.current = { y: event.clientY, share };
        }}
        onPointerMove={turn}
        onPointerUp={() => {
          grab.current = null;
        }}
        onDoubleClick={slider.onDoubleClick}
      >
        <input
          ref={range}
          type="range"
          aria-label={`${label} slider`}
          {...slider}
          className="pointer-events-none absolute inset-0 opacity-0"
        />
        <svg
          viewBox="0 0 56 56"
          className="size-14 fill-none"
          strokeWidth="5"
          strokeLinecap="round"
          aria-hidden
        >
          <path d={arc(0, 1)} className="stroke-border" />
          {Math.abs(share - from) > 0.005 && (
            <path d={arc(Math.min(from, share), Math.max(from, share))} stroke={color} />
          )}
          <path
            d="M28 15V21"
            strokeWidth="3"
            className="stroke-text"
            transform={`rotate(${share * 270 - 135} 28 28)`}
          />
        </svg>
      </div>
      <label htmlFor={id}>{label}</label>
      <span className="flex items-center justify-center text-text-muted">
        <input
          id={id}
          {...number}
          style={{ width: `${Math.max(2, number.value.length)}ch` }}
          className="rounded-md bg-transparent text-center hover:bg-elevated focus:bg-elevated focus:text-text"
        />
        {unit && <span className="ml-0.5">{unit}</span>}
      </span>
    </div>
  );
}
