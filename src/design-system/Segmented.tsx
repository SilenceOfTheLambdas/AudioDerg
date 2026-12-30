import type { ReactNode } from "react";

/** A row of choices where one is on. */
export function Segmented<T extends string>(props: {
  label: string;
  value: T;
  options: [T, ReactNode][];
  onChange: (value: T) => void;
}) {
  return (
    <fieldset aria-label={props.label} className="flex gap-0.5 rounded-full bg-panel p-1">
      {props.options.map(([value, text]) => (
        <button
          key={value}
          type="button"
          aria-pressed={value === props.value}
          onClick={() => props.onChange(value)}
          className="h-7 rounded-full px-4 text-text-muted hover:text-text aria-pressed:bg-[#34363c] aria-pressed:text-text"
        >
          {text}
        </button>
      ))}
    </fieldset>
  );
}
