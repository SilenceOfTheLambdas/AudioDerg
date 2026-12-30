import { useId, useState } from "react";
import { inputClass } from "../../design-system/Field.tsx";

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
  /** Slider on its own line, for narrow panels. */
  compact?: boolean;
  onChange: (value: number) => void;
};

const TRAVEL = 1000;

/** A slider with an editable number. Arrows step, Shift+arrows step ×10, double-click resets. */
export function Slider({ label, value, min, max, step, defaultValue, unit, log, compact, onChange }: Props) {
  const id = useId();
  // What is being typed, until the field is left.
  const [draft, setDraft] = useState<string | null>(null);
  const clean = (v: number) => Number(Math.min(max, Math.max(min, Math.round(v / step) * step)).toFixed(4));
  const toTravel = (v: number) => (log ? (Math.log(v / min) / Math.log(max / min)) * TRAVEL : v);
  return (
    <div
      className={`grid items-center gap-x-2 ${compact ? "grid-cols-[1fr_5rem_1.5rem]" : "grid-cols-[6rem_1fr_5rem_1.5rem] gap-y-2"}`}
    >
      <label htmlFor={id} className="text-text-muted">
        {label}
      </label>
      <input
        type="range"
        aria-label={`${label} slider`}
        min={log ? 0 : min}
        max={log ? TRAVEL : max}
        step={log ? 1 : step}
        value={toTravel(value)}
        onChange={(e) => {
          const raw = Number(e.target.value);
          onChange(clean(log ? min * (max / min) ** (raw / TRAVEL) : raw));
        }}
        onKeyDown={(e) => {
          const direction = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
          if (!direction) return;
          e.preventDefault();
          onChange(clean(value + direction * step * (e.shiftKey ? 10 : 1)));
        }}
        onDoubleClick={() => onChange(defaultValue)}
        className={compact ? "order-last col-span-3 w-full accent-accent-music" : "min-w-0 accent-accent-sfx"}
      />
      <input
        id={id}
        inputMode="decimal"
        value={draft ?? String(value)}
        onChange={(e) => {
          setDraft(e.target.value);
          const typed = Number(e.target.value);
          if (e.target.value.trim() !== "" && typed >= min && typed <= max) onChange(clean(typed));
        }}
        onBlur={() => setDraft(null)}
        className={`h-7 text-right font-mono ${inputClass}`}
      />
      <span className="text-text-muted">{unit}</span>
    </div>
  );
}
