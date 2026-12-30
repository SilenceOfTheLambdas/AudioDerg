import { type InputHTMLAttributes, useId } from "react";

type Props = InputHTMLAttributes<HTMLInputElement> & { label: string };

export function Field({ label, className = "", ...props }: Props) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block text-text-muted">
        {label}
      </label>
      <input id={id} className="control w-full" spellCheck={false} {...props} />
    </div>
  );
}
