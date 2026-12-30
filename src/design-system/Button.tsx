import type { ButtonHTMLAttributes } from "react";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "default" | "primary" | "ghost" };

const variants = {
  default: "border-control-border bg-elevated hover:enabled:border-text-muted",
  primary: "border-accent-sfx bg-accent-sfx font-medium text-bg hover:enabled:brightness-110",
  ghost: "border-transparent hover:enabled:bg-elevated",
};

export function Button({ variant = "default", className = "", type = "button", ...props }: Props) {
  return (
    <button
      type={type}
      className={`inline-flex h-7 items-center justify-center gap-1.5 rounded-md border px-2.5 whitespace-nowrap disabled:cursor-default disabled:opacity-45 ${variants[variant]} ${className}`}
      {...props}
    />
  );
}
