import type { ButtonHTMLAttributes } from "react";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "default" | "primary" | "ghost" };

const variants = {
  default: "bg-elevated hover:enabled:bg-[#34363c] aria-pressed:bg-accent/20! aria-pressed:text-accent",
  primary: "bg-text font-semibold text-bg hover:enabled:bg-white",
  ghost: "text-text-muted hover:enabled:bg-elevated hover:enabled:text-text aria-pressed:text-accent!",
};

/** A pill. Toggles (`aria-pressed`) tint with the studio's accent when on. */
export function Button({ variant = "default", className = "", type = "button", ...props }: Props) {
  return (
    <button
      type={type}
      className={`inline-flex h-8 min-w-8 items-center justify-center gap-1.5 rounded-full px-3 whitespace-nowrap disabled:cursor-default disabled:opacity-40 ${variants[variant]} ${className}`}
      {...props}
    />
  );
}
