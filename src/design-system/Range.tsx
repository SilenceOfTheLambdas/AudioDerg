import type { CSSProperties, InputHTMLAttributes } from "react";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "min" | "max" | "value"> & {
  min: number;
  max: number;
  value: number;
  /** Fill from the middle, for values that go both ways. */
  centred?: boolean;
};

/** A native slider with a filled track. */
export function Range({ centred, className = "", ...props }: Props) {
  const share = (props.value - props.min) / (props.max - props.min || 1);
  const from = centred ? 0.5 : 0;
  // The thumb's centre stops half a thumb short of each end.
  const at = (s: number) => `calc(${s * 100}% + ${(0.5 - s) * 0.875}rem)`;
  const style = {
    "--from": centred ? at(Math.min(from, share)) : "0%",
    "--to": at(Math.max(from, share)),
  } as CSSProperties;
  return <input type="range" className={`range ${className}`} style={style} {...props} />;
}
