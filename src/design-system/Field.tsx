import { type InputHTMLAttributes, useId } from "react";

export const inputClass =
  "w-full rounded-md border border-control-border bg-bg px-2 text-text placeholder:text-text-muted";

type Props = InputHTMLAttributes<HTMLInputElement> & { label: string };

export function Field({ label, className = "", ...props }: Props) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block text-text-muted">
        {label}
      </label>
      <input id={id} className={`h-7 ${inputClass}`} spellCheck={false} {...props} />
    </div>
  );
}
